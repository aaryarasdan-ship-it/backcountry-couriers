import * as THREE from 'three';
import {
  DriveMode,
  SurfaceType,
  VehicleConfig,
  VehicleTelemetry,
} from '../types';
import { SURFACES } from '../world/surfaces';
import { TerrainSystem } from '../world/terrain';
import { ObstacleSystem } from '../world/obstacles';
import { TreeCollider } from '../world/foliage';
import { ControlState } from './input';
import { sampleEngineTorqueFactor } from './vehicleConfig';

interface WheelRuntime {
  compression: number;
  prevCompression: number;
  suspensionLength: number;
  angularVelocity: number;
  spinAngle: number;
  steerAngle: number;
  grounded: boolean;
  surface: SurfaceType;
  normalLoad: number;
  slipRatio: number;
  slipAngleDeg: number;
  gripUsed: number;
  sinkDepth: number;
  inWaterDepth: number;
  worldContactPoint: THREE.Vector3;
  worldHubPos: THREE.Vector3;
  contactNormal: THREE.Vector3;
}

const GRAVITY = 9.81;

export class VehiclePhysics {
  public readonly config: VehicleConfig;
  public readonly position = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();
  public readonly quaternion = new THREE.Quaternion();
  public readonly angularVelocity = new THREE.Vector3();

  // Drivetrain & realistic engine flywheel state
  public driveMode: DriveMode = '4H';
  public diffLock = false;
  public autoTransmission = true;
  public headlightsOn = true;
  public gear = 1; // -1 = R, 0 = N, 1..5 = forward
  public rpm = 750;
  private engineOmega = (750 * Math.PI * 2) / 60;
  private turboBoost = 0; // 0..1 spool for diesel turbo
  private engineLoad = 0; // 0..1 load ratio
  private shiftClutchTimer = 0;
  private cvtRatio = 3.9;
  public tripKm = 0;
  public fuelPct = 100;
  public cargoMassKg = 0;
  private shiftCooldown = 0;

  // Steering state
  private steerAngle = 0;

  // Diagonal local inertia tensor for box of mass M and half-extents (hx, hy, hz)
  private readonly invInertiaLocal = new THREE.Vector3();
  private readonly wheels: WheelRuntime[] = [];

  // Reusable scratch vectors to avoid GC pressure at 120Hz
  private readonly forceAccum = new THREE.Vector3();
  private readonly torqueAccum = new THREE.Vector3();
  private readonly tmpVec1 = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();
  private readonly tmpVec3 = new THREE.Vector3();
  private readonly tmpVec4 = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();

  private bellyDragActive = false;
  private inWater = false;
  public lastImpactIntensity = 0;

  // Telemetry snapshot
  public readonly telemetry: VehicleTelemetry;

  // Chassis belly & bumper contact points in local space
  private readonly chassisProbePoints: THREE.Vector3[];

  constructor(config: VehicleConfig) {
    this.config = config;

    // Inertia tensor for solid cuboid: I = (1/12) * m * (a^2 + b^2)
    const m = config.mass;
    const wx = config.chassisHalfExtents.x * 2;
    const wy = config.chassisHalfExtents.y * 2;
    const wz = config.chassisHalfExtents.z * 2;
    const ix = ((m * (wy * wy + wz * wz)) / 12) * 1.12;
    const iy = ((m * (wx * wx + wz * wz)) / 12) * 1.08;
    const iz = ((m * (wx * wx + wy * wy)) / 12) * 1.18;
    this.invInertiaLocal.set(1 / ix, 1 / iy, 1 / iz);

    for (const w of config.wheels) {
      this.wheels.push({
        compression: 0.25,
        prevCompression: 0.25,
        suspensionLength: w.restLength * 0.8,
        angularVelocity: 0,
        spinAngle: 0,
        steerAngle: 0,
        grounded: false,
        surface: 'tarmac',
        normalLoad: 0,
        slipRatio: 0,
        slipAngleDeg: 0,
        gripUsed: 0,
        sinkDepth: 0,
        inWaterDepth: 0,
        worldContactPoint: new THREE.Vector3(),
        worldHubPos: new THREE.Vector3(),
        contactNormal: new THREE.Vector3(0, 1, 0),
      });
    }

    const he = config.chassisHalfExtents;
    this.chassisProbePoints = [
      // Underbody skid plate & rockers (for high-centering & rock scraping)
      new THREE.Vector3(0, -he.y * 0.72, 0.2),
      new THREE.Vector3(0, -he.y * 0.72, -0.5),
      new THREE.Vector3(he.x * 0.82, -he.y * 0.55, he.z * 0.92),
      new THREE.Vector3(-he.x * 0.82, -he.y * 0.55, he.z * 0.92),
      new THREE.Vector3(he.x * 0.82, -he.y * 0.55, -he.z * 0.92),
      new THREE.Vector3(-he.x * 0.82, -he.y * 0.55, -he.z * 0.92),
      // Roof/rollbar points so flipping upside down collides cleanly
      new THREE.Vector3(he.x * 0.72, he.y * 2.1, 0.35),
      new THREE.Vector3(-he.x * 0.72, he.y * 2.1, 0.35),
      new THREE.Vector3(he.x * 0.72, he.y * 2.1, -0.75),
      new THREE.Vector3(-he.x * 0.72, he.y * 2.1, -0.75),
    ];

    this.telemetry = {
      speedKmh: 0,
      rpm: config.idleRpm,
      gear: 1,
      driveMode: this.driveMode,
      diffLock: this.diffLock,
      handbrake: false,
      throttle: 0,
      brake: 0,
      steer: 0,
      pitchDeg: 0,
      rollDeg: 0,
      bellyDragActive: false,
      inWater: false,
      autoTransmission: this.autoTransmission,
      transmissionType: config.transmissionType,
      headlightsOn: this.headlightsOn,
      tripKm: 0,
      fuelPct: 100,
      turboBoost: 0,
      engineLoad: 0,
      wheels: this.wheels.map((w, idx) => ({
        id: config.wheels[idx].id,
        label: config.wheels[idx].label,
        grounded: false,
        surface: 'tarmac',
        compression: 0,
        suspensionLength: config.wheels[idx].restLength,
        normalLoad: 0,
        slipRatio: 0,
        slipAngleDeg: 0,
        gripUsed: 0,
        sinkDepth: 0,
        angularVelocity: 0,
        steerAngle: 0,
        worldContactPoint: w.worldContactPoint,
        worldHubPos: w.worldHubPos,
        inWaterDepth: 0,
      })),
    };
  }

  public resetAt(pos: THREE.Vector3, headingRad: number): void {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.angularVelocity.set(0, 0, 0);
    this.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingRad);
    this.gear = 1;
    this.rpm = this.config.idleRpm;
    this.engineOmega = (this.config.idleRpm * Math.PI * 2) / 60;
    this.turboBoost = 0;
    this.engineLoad = 0;
    this.shiftClutchTimer = 0;
    this.cvtRatio = this.config.cvtRatioMax ?? 3.9;
    this.steerAngle = 0;
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      w.angularVelocity = 0;
      w.compression = 0.2;
      w.prevCompression = 0.2;
      w.sinkDepth = 0;
    }
  }

  /** Upright truck in place if flipped or hopelessly high-centered */
  public recoverInPlace(terrain: TerrainSystem): void {
    const sample = terrain.sample(this.position.x, this.position.z);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.quaternion);
    const yaw = Math.atan2(forward.x, forward.z);
    this.resetAt(
      new THREE.Vector3(
        this.position.x,
        sample.height + 1.15,
        this.position.z
      ),
      yaw
    );
  }

  public cycleDriveMode(): void {
    if (this.driveMode === '2H') this.driveMode = '4H';
    else if (this.driveMode === '4H') this.driveMode = '4L';
    else this.driveMode = '2H';
  }

  public toggleDiffLock(): void {
    this.diffLock = !this.diffLock;
  }

  public toggleAutoTransmission(): void {
    if (this.config.transmissionType === 'cvt') return;
    this.autoTransmission = !this.autoTransmission;
  }

  public toggleHeadlights(): void {
    this.headlightsOn = !this.headlightsOn;
  }

  public shiftUp(): void {
    if (this.config.transmissionType === 'cvt') {
      if (this.gear === -1) this.gear = 1;
      return;
    }
    if (this.gear < 5) {
      this.gear = this.gear === -1 ? 1 : this.gear + 1;
      this.shiftCooldown = 0.25;
      this.shiftClutchTimer = 0.14;
    }
  }

  public shiftDown(): void {
    if (this.config.transmissionType === 'cvt') {
      if (this.gear === 1) this.gear = -1;
      return;
    }
    if (this.gear > -1) {
      this.gear = this.gear === 1 ? -1 : this.gear - 1;
      this.shiftCooldown = 0.25;
      this.shiftClutchTimer = 0.12;
    }
  }

  public getWheelSpinAngle(index: number): number {
    return this.wheels[index]?.spinAngle ?? 0;
  }

  private getGearRatio(): number {
    if (this.gear === 0) return 0;
    if (this.config.transmissionType === 'cvt') {
      return this.gear === -1 ? -(this.config.cvtRatioMax ?? 3.8) : this.cvtRatio;
    }
    if (this.gear === -1) return this.config.gearRatios[0];
    return this.config.gearRatios[this.gear] ?? 1;
  }

  private isWheelDriven(index: number): boolean {
    if (this.driveMode === '2H') {
      return !this.config.wheels[index].isFront; // Rear-wheel drive
    }
    return true; // 4H and 4L drive all 4 wheels
  }

  private addForceAtWorldPoint(force: THREE.Vector3, worldPoint: THREE.Vector3): void {
    this.forceAccum.add(force);
    const worldCom = this.tmpVec4
      .copy(this.config.comOffset)
      .applyQuaternion(this.quaternion)
      .add(this.position);
    const r = this.tmpVec3.copy(worldPoint).sub(worldCom);
    this.torqueAccum.add(r.cross(force));
  }

  public step(
    dt: number,
    controls: ControlState,
    terrain: TerrainSystem,
    obstacles: ObstacleSystem,
    nearbyTrunks: TreeCollider[] = []
  ): void {
    const totalMass = this.config.mass + this.cargoMassKg;
    this.forceAccum.set(0, -totalMass * GRAVITY, 0);
    this.torqueAccum.set(0, 0, 0);
    this.bellyDragActive = false;
    this.inWater = false;
    this.lastImpactIntensity = 0;

    // Local basis vectors in world space
    this.tmpForward.set(0, 0, 1).applyQuaternion(this.quaternion).normalize();
    this.tmpUp.set(0, 1, 0).applyQuaternion(this.quaternion).normalize();
    this.tmpRight.crossVectors(this.tmpForward, this.tmpUp).normalize();

    const forwardSpeed = this.velocity.dot(this.tmpForward);

    // 1. Speed-sensitive steering (full lock at low speed, calmer at higher speed)
    const speedFactor = THREE.MathUtils.clamp(Math.abs(forwardSpeed) / 24, 0, 1);
    const effectiveMaxSteer =
      this.config.maxSteerAngle * THREE.MathUtils.lerp(1.0, 0.42, speedFactor);
    const targetSteer = controls.steerTarget * effectiveMaxSteer;
    const steerDelta = targetSteer - this.steerAngle;
    const maxStep = this.config.steerSpeed * dt;
    this.steerAngle += THREE.MathUtils.clamp(steerDelta, -maxStep, maxStep);

    // 2. Smart auto-transmission + reverse handling
    let effectiveThrottle = controls.throttle;
    let effectiveBrake = controls.brake;

    if (this.shiftCooldown > 0) this.shiftCooldown -= dt;
    if (this.shiftClutchTimer > 0) this.shiftClutchTimer -= dt;

    if (this.config.transmissionType === 'cvt') {
      // Utility ATV CVT: seamless Forward (H/L) & Reverse (R) with zero discrete gear shifts
      if (this.gear >= 1) {
        if (controls.brake > 0.15 && controls.throttle < 0.05 && forwardSpeed < 0.65) {
          this.gear = -1;
          this.shiftCooldown = 0.2;
        }
      } else if (this.gear === -1) {
        if (controls.throttle > 0.15 && forwardSpeed > -0.65) {
          this.gear = 1;
          this.shiftCooldown = 0.2;
        }
      }

      if (this.gear === -1) {
        effectiveThrottle = controls.brake;
        effectiveBrake = controls.throttle;
      }

      // Centrifugal primary variator + torque-sensing secondary helix:
      // Smoothly varies belt ratio to hold engine in its sweet-spot powerband under throttle,
      // and backshifts deeply when climbing steep hills or plowing through mud!
      const ratioMin = this.config.cvtRatioMin ?? 0.86;
      const ratioMax = this.config.cvtRatioMax ?? 3.95;
      const targetShiftRpm =
        (this.config.cvtShiftRpm ?? 5200) * (0.68 + 0.32 * effectiveThrottle);

      if (this.gear === 1) {
        // Error > 0 means engine is spinning faster than shift target -> lengthen belt (lower ratio)
        // Error < 0 means engine is bogging under hill/mud load -> backshift belt (higher ratio)
        const rpmError = (this.rpm - targetShiftRpm) / 1400;
        const loadBackshift = this.engineLoad * 0.55;
        const beltRate = (loadBackshift - rpmError) * 2.6;
        // At very low speed, gently return belt toward launch ratioMax
        const lowSpeedBias = Math.abs(forwardSpeed) < 1.8 ? (ratioMax - this.cvtRatio) * 1.4 : 0;
        this.cvtRatio = THREE.MathUtils.clamp(
          this.cvtRatio + (beltRate + lowSpeedBias) * dt,
          ratioMin,
          ratioMax
        );
      } else {
        this.cvtRatio = ratioMax;
      }
    } else if (this.autoTransmission) {
      if (this.gear >= 1) {
        if (controls.brake > 0.15 && controls.throttle < 0.05 && forwardSpeed < 0.65) {
          this.gear = -1;
          this.shiftCooldown = 0.25;
          this.shiftClutchTimer = 0.12;
        }
      } else if (this.gear === -1) {
        if (controls.throttle > 0.15 && forwardSpeed > -0.65) {
          this.gear = 1;
          this.shiftCooldown = 0.25;
          this.shiftClutchTimer = 0.12;
        }
      }

      if (this.gear === -1) {
        effectiveThrottle = controls.brake;
        effectiveBrake = controls.throttle;
      }

      if (this.gear >= 1 && this.shiftCooldown <= 0) {
        const upRpm = this.config.redlineRpm * (this.driveMode === '4L' ? 0.80 : 0.86);
        // Kick down earlier under heavy throttle / hill-climbing load so engine stays in powerband
        const kickdownFrac = effectiveThrottle > 0.6 ? 0.48 : 0.34;
        const downRpm = Math.max(
          this.config.idleRpm + 380,
          this.config.redlineRpm * kickdownFrac
        );
        if (this.rpm > upRpm && this.gear < 5 && effectiveThrottle > 0.25 && this.engineLoad < 0.92) {
          this.gear++;
          this.shiftCooldown = 0.38;
          this.shiftClutchTimer = 0.14;
        } else if (this.rpm < downRpm && this.gear > 1) {
          this.gear--;
          this.shiftCooldown = 0.32;
          this.shiftClutchTimer = 0.10;
        }
      }
    } else if (this.gear === -1) {
      effectiveThrottle = controls.throttle;
      effectiveBrake = controls.brake;
    }

    // 3. Suspension ray/point sampling for all 4 wheels
    const tuning = this.config.tuning;
    const wheelContacts: Array<{
      surfProps: (typeof SURFACES)[SurfaceType];
      waterDepth: number;
      rutDepth: number;
      isRigidSurface: boolean;
    }> = [];

    for (let i = 0; i < this.wheels.length; i++) {
      const spec = this.config.wheels[i];
      const w = this.wheels[i];
      w.prevCompression = w.compression;

      // Ackermann steering geometry (inner wheel turns slightly sharper than outer)
      if (spec.isFront) {
        const ack =
          this.steerAngle *
          (spec.isLeft
            ? this.steerAngle > 0
              ? 1.08
              : 0.92
            : this.steerAngle < 0
              ? 1.08
              : 0.92);
        w.steerAngle = ack;
      } else {
        w.steerAngle = 0;
      }

      const attachWorld = this.tmpVec1
        .copy(spec.localPos)
        .applyQuaternion(this.quaternion)
        .add(this.position);

      const probeX = attachWorld.x - this.tmpUp.x * spec.restLength;
      const probeZ = attachWorld.z - this.tmpUp.z * spec.restLength;

      const tSample = terrain.sample(probeX, probeZ);
      const obs = obstacles.sampleSurfaceAbove(probeX, probeZ, tSample.height);

      let groundY = tSample.height;
      let groundNormal = tSample.normal;
      let surface = tSample.surface;
      let rutDepth = tSample.rutDepth;
      const waterDepth = obs ? 0 : tSample.waterDepth;

      if (obs) {
        groundY = obs.height;
        groundNormal = obs.normal;
        surface = obs.surface;
        rutDepth = 0;
      }

      const surfProps = SURFACES[surface];
      // Keep micro-bumps non-negative and zero on sealed tarmac so tires never dip below solid roads!
      const microBump =
        surface === 'tarmac' || obs?.isRigidSurface
          ? surface === 'tarmac'
            ? 0
            : (Math.sin(probeX * 3.7 + probeZ * 2.9) * 0.5 + 0.5) * surfProps.roughness * 0.25
          : (Math.sin(probeX * 3.7 + probeZ * 2.9) * 0.5 + 0.5) * surfProps.roughness * 0.45;
      groundY += microBump;

      const verticalGap = (attachWorld.y - groundY) / Math.max(0.35, this.tmpUp.y);
      const distToTireBottom = verticalGap - spec.radius;

      w.surface = surface;
      w.sinkDepth = rutDepth;
      w.inWaterDepth = waterDepth;
      if (waterDepth > 0.08) this.inWater = true;

      if (distToTireBottom < spec.restLength && this.tmpUp.y > 0.1) {
        w.grounded = true;
        const clampedLen = Math.max(
          spec.restLength - spec.maxTravel,
          distToTireBottom
        );
        const rawCompression = spec.restLength - distToTireBottom;
        w.suspensionLength = clampedLen;
        w.compression = THREE.MathUtils.clamp(rawCompression / spec.maxTravel, 0, 1.35);

        const compVel = (w.compression - w.prevCompression) * (spec.maxTravel / dt);
        const springK = spec.springRate * tuning.suspensionStiffness;
        const dampC =
          (compVel >= 0 ? spec.bumpDamping : spec.reboundDamping) *
          tuning.dampingMultiplier;

        let bumpStopForce = 0;
        if (rawCompression > spec.maxTravel * 0.85) {
          const excess = rawCompression - spec.maxTravel * 0.85;
          bumpStopForce = excess * springK * 4.5;
        }

        const suspForceMag = Math.max(
          0,
          rawCompression * springK + compVel * dampC + bumpStopForce
        );
        w.normalLoad = suspForceMag;

        w.contactNormal.copy(groundNormal);
        w.worldContactPoint.set(probeX, groundY, probeZ);
        w.worldHubPos.copy(attachWorld).addScaledVector(this.tmpUp, -clampedLen);

        const forceDir = this.tmpVec2
          .copy(groundNormal)
          .lerp(this.tmpUp, 0.35)
          .normalize();
        this.addForceAtWorldPoint(
          forceDir.multiplyScalar(suspForceMag),
          w.worldContactPoint
        );
      } else {
        w.grounded = false;
        w.compression = 0;
        w.normalLoad = 0;
        w.suspensionLength = spec.restLength;
        w.worldHubPos.copy(attachWorld).addScaledVector(this.tmpUp, -spec.restLength);
        w.worldContactPoint
          .copy(w.worldHubPos)
          .addScaledVector(this.tmpUp, -spec.radius);
      }

      wheelContacts.push({
        surfProps,
        waterDepth,
        rutDepth,
        isRigidSurface: Boolean(obs?.isRigidSurface),
      });
    }

    // 4. Anti-roll bars (front axle: 0 & 1, rear axle: 2 & 3)
    this.applyAntiRollBar(0, 1, this.config.frontAntiRoll * tuning.suspensionStiffness);
    this.applyAntiRollBar(2, 3, this.config.rearAntiRoll * tuning.suspensionStiffness);

    // 5. Realistic Dynamic Engine Flywheel + Clutch / Torque Converter + Drivetrain Simulation
    const gearRatio = this.getGearRatio();
    const lowMult = this.driveMode === '4L' ? this.config.lowRangeMultiplier : 1.0;
    const totalRatio = gearRatio * this.config.finalDrive * lowMult;
    const absTotalRatio = Math.abs(totalRatio);
    const massRatio = this.config.mass / 1920;
    const isDiesel = this.config.engineSoundProfile === 'diesel';

    let avgDrivenOmega = 0;
    let drivenCount = 0;
    for (let i = 0; i < this.wheels.length; i++) {
      if (this.isWheelDriven(i)) {
        avgDrivenOmega += this.wheels[i].angularVelocity;
        drivenCount++;
      }
    }
    avgDrivenOmega /= Math.max(1, drivenCount);

    // Transmission input shaft angular velocity (positive when rolling in the selected gear direction)
    const transInputOmega = avgDrivenOmega * totalRatio;
    const idleOmega = (this.config.idleRpm * Math.PI * 2) / 60;
    const redlineOmega = (this.config.redlineRpm * Math.PI * 2) / 60;

    // Turbo boost spool (for 2.8L turbodiesel: builds under throttle & mid-RPM, spools down off-throttle)
    if (isDiesel) {
      const rpmSpool = THREE.MathUtils.clamp((this.rpm - 1250) / 1400, 0, 1);
      const targetBoost = effectiveThrottle * rpmSpool;
      const spoolRate = targetBoost > this.turboBoost ? 2.4 : 4.2;
      this.turboBoost = THREE.MathUtils.lerp(
        this.turboBoost,
        targetBoost,
        Math.min(1, dt * spoolRate)
      );
    } else {
      this.turboBoost = 0;
    }

    // Combustion torque from throttle + idle governor (prevents stalling at zero throttle,
    // while still letting the engine genuinely lug down under heavy hill/mud load!)
    const torqueFactor = sampleEngineTorqueFactor(
      this.rpm,
      this.config.redlineRpm,
      isDiesel
    );
    const boostMult = isDiesel ? 0.86 + this.turboBoost * 0.24 : 1.0;
    const maxEngineTorque =
      this.config.peakTorque * torqueFactor * boostMult * tuning.engineTorqueMultiplier;

    const revLimiter =
      this.rpm >= this.config.redlineRpm
        ? 0.0
        : this.rpm > this.config.redlineRpm - 320
          ? (this.config.redlineRpm - this.rpm) / 320
          : 1.0;

    // Smooth idle governor keeps engine running at idle when unloaded
    const idleError = idleOmega - this.engineOmega;
    const idleGovTorque =
      idleError > 0
        ? Math.min(this.config.peakTorque * 0.45, idleError * (1.8 * Math.max(0.25, massRatio)))
        : 0;

    const shapedThrottle = Math.pow(effectiveThrottle, 1.2);
    const combustionTorque =
      shapedThrottle * maxEngineTorque * revLimiter +
      idleGovTorque * (1 - shapedThrottle * 0.65);

    // Internal pumping & friction drag (produces real compression engine braking off-throttle!)
    const rpmNorm = THREE.MathUtils.clamp(
      (this.engineOmega - idleOmega * 0.5) / Math.max(1, redlineOmega - idleOmega * 0.5),
      0,
      1.2
    );
    const engineFrictionTorque =
      this.config.engineBrakeTorque * (0.14 + 0.86 * rpmNorm) * (1 - shapedThrottle * 0.72);

    // Auto-Clutch / Torque Converter coupling between Engine Flywheel and Transmission Input Shaft
    const engineFlywheelInertia = 0.24 * (0.28 + 0.72 * massRatio);
    let clutchTorque = 0;

    if (gearRatio !== 0 && this.shiftClutchTimer <= 0) {
      const absInputOmega = Math.abs(transInputOmega);
      let clutchEngagement = 0;

      if (effectiveThrottle >= 0.04) {
        // On throttle: engage progressively above idle so launches & low-speed crawling are smooth
        const speedEngage = THREE.MathUtils.clamp(absInputOmega / (idleOmega * 0.95), 0, 1);
        const launchEngage = THREE.MathUtils.clamp(
          (this.engineOmega - idleOmega * 0.80) / (idleOmega * 0.90),
          0.20,
          1.0
        );
        clutchEngagement = Math.max(speedEngage, launchEngage);
      } else if (effectiveBrake > 0.08 && absInputOmega < idleOmega * 1.35) {
        // Braking to a stop: cleanly press the auto-clutch so engine doesn't fight the brakes!
        clutchEngagement = 0;
      } else {
        // Off-throttle coasting: keep clutch engaged for engine braking at speed,
        // then smoothly disengage as RPM falls toward idle so the car coasts cleanly to a stop!
        clutchEngagement = THREE.MathUtils.clamp(
          (absInputOmega - idleOmega * 0.78) / (idleOmega * 0.55),
          0,
          1
        );
      }

      const maxClutchCapacity = this.config.peakTorque * 1.55 * clutchEngagement;
      const rawCouple = ((this.engineOmega - transInputOmega) * engineFlywheelInertia) / 0.042;
      clutchTorque = THREE.MathUtils.clamp(rawCouple, -maxClutchCapacity, maxClutchCapacity);

      // Crucial: when off-throttle, never push positive idle-governor creep torque to the wheels!
      // (Only allow negative engine-braking torque in the current gear direction.)
      if (effectiveThrottle < 0.04) {
        clutchTorque = Math.min(0, clutchTorque);
      }
    }

    // Integrate actual Engine Flywheel angular velocity!
    const netEngineTorque = combustionTorque - engineFrictionTorque - clutchTorque;
    this.engineOmega += (netEngineTorque / engineFlywheelInertia) * dt;
    // Physical floor (never spins backwards; can lug down below idle under severe overload!)
    const minLugOmega = idleOmega * 0.55;
    const maxOverRevOmega = redlineOmega * 1.04;
    this.engineOmega = THREE.MathUtils.clamp(this.engineOmega, minLugOmega, maxOverRevOmega);
    this.rpm = (this.engineOmega * 60) / (Math.PI * 2);

    // Engine load indicator (0 = free rev / coasting, 1 = fighting heavy hill/mud resistance)
    this.engineLoad = THREE.MathUtils.clamp(
      Math.abs(clutchTorque) / Math.max(1, maxEngineTorque),
      0,
      1
    );

    // Gentle fuel burn proportional to RPM + throttle load
    const burnRate = 0.004 + effectiveThrottle * 0.018 * (this.rpm / this.config.redlineRpm);
    this.fuelPct = Math.max(0, this.fuelPct - burnRate * dt);

    // Torque transmitted to the wheels is directly the clutch output * gear ratio * efficiency!
    // (When climbing a steep hill in low range, lowMult multiplies this torque cleanly.)
    const totalWheelDriveTorque = clutchTorque * totalRatio * 0.84;

    // TRUE OPEN DIFFERENTIAL vs LOCKED DIFFERENTIAL:
    const wheelDriveTorques = new Float32Array(4);
    if (drivenCount > 0 && Math.abs(totalWheelDriveTorque) > 0.1) {
      const equalShare = totalWheelDriveTorque / drivenCount;

      if (this.diffLock) {
        for (let i = 0; i < 4; i++) {
          if (this.isWheelDriven(i)) wheelDriveTorques[i] = equalShare;
        }
      } else {
        let minCap = Infinity;
        const caps = [0, 0, 0, 0];
        for (let i = 0; i < 4; i++) {
          if (!this.isWheelDriven(i)) continue;
          const w = this.wheels[i];
          const spec = this.config.wheels[i];
          const mu = wheelContacts[i].surfProps.grip * tuning.gripMultiplier;
          const cap = w.grounded ? w.normalLoad * mu * spec.radius : 12 * massRatio;
          caps[i] = cap;
          if (cap < minCap) minCap = cap;
        }

        const openDiffCap = minCap * 1.15 + 140 * massRatio;
        const sign = Math.sign(equalShare);
        const absShare = Math.abs(equalShare);

        for (let i = 0; i < 4; i++) {
          if (!this.isWheelDriven(i)) continue;
          const isLowestTraction = caps[i] <= minCap * 1.08;
          const appliedMag = isLowestTraction
            ? Math.min(absShare, openDiffCap * 1.35)
            : Math.min(absShare, openDiffCap);
          wheelDriveTorques[i] = sign * appliedMag;
        }
      }
    }

    // Effective wheel rotational inertia (mild driveline inertia since engine flywheel is now simulated separately)
    const drivelineInertia = 0.09 * massRatio;
    const reflectedInertiaPerWheel =
      absTotalRatio > 0.1
        ? (drivelineInertia * absTotalRatio * absTotalRatio) / Math.max(1, drivenCount)
        : 0;

    // Max physical wheel angular speed allowed by current gear at redline
    const maxGearWheelOmega =
      absTotalRatio > 0.1
        ? ((this.config.redlineRpm + 250) * (2 * Math.PI)) / (60 * absTotalRatio)
        : 80;

    // 6. Per-wheel tire forces, Pacejka-style slip curves, mud churning & rut deformation
    for (let i = 0; i < this.wheels.length; i++) {
      const spec = this.config.wheels[i];
      const w = this.wheels[i];
      const { surfProps, waterDepth, rutDepth } = wheelContacts[i];
      const isDriven = this.isWheelDriven(i);
      const effInertia = spec.inertia + (isDriven ? reflectedInertiaPerWheel : 0);

      // Wheel heading basis projected onto ground plane
      this.tmpQuat.setFromAxisAngle(this.tmpUp, w.steerAngle);
      const wheelFwd = this.tmpVec1.copy(this.tmpForward).applyQuaternion(this.tmpQuat);
      wheelFwd
        .addScaledVector(w.contactNormal, -wheelFwd.dot(w.contactNormal))
        .normalize();
      const wheelRight = this.tmpVec2.crossVectors(wheelFwd, w.contactNormal).normalize();

      // Brake & parking brake torque
      let brakeTorque =
        effectiveBrake *
        (spec.isFront ? this.config.brakeTorqueFront : this.config.brakeTorqueRear);
      if (controls.handbrake) {
        if (!spec.isFront) {
          brakeTorque += this.config.handbrakeTorque;
        } else if (this.velocity.length() < 2.2) {
          // When parked at low speed, also lock front wheels via park pawl / firm hold
          // (At speed, handbrake stays rear-only so hairpin slides still work!)
          brakeTorque += this.config.handbrakeTorque * 0.85;
        }
      }

      if (!w.grounded) {
        const netAirDrive = wheelDriveTorques[i];
        const drag = 25;
        const requiredBrake = Math.abs((w.angularVelocity * effInertia) / dt + netAirDrive);
        if (brakeTorque >= requiredBrake) {
          w.angularVelocity = 0;
        } else {
          const brakeDir = Math.sign(w.angularVelocity + (netAirDrive / effInertia) * dt || 1);
          const netTorque = netAirDrive - brakeDir * (brakeTorque + drag);
          w.angularVelocity += (netTorque / effInertia) * dt;
        }
        w.angularVelocity = THREE.MathUtils.clamp(
          w.angularVelocity,
          -maxGearWheelOmega,
          maxGearWheelOmega
        );
        w.spinAngle += w.angularVelocity * dt;
        w.slipRatio = 0;
        w.slipAngleDeg = 0;
        w.gripUsed = 0;
        continue;
      }

      // World velocity at tire contact patch: v_c = v + omega x r
      const worldCom = this.tmpVec4
        .copy(this.config.comOffset)
        .applyQuaternion(this.quaternion)
        .add(this.position);
      const rContact = this.tmpVec3.copy(w.worldContactPoint).sub(worldCom);
      const vContact = new THREE.Vector3()
        .copy(this.angularVelocity)
        .cross(rContact)
        .add(this.velocity);

      const vLong = vContact.dot(wheelFwd);
      const vLat = vContact.dot(wheelRight);

      // Slip ratio & slip angle
      const wheelSurfaceSpeed = w.angularVelocity * spec.radius;
      const freeRollingOmega = vLong / spec.radius;
      const denom = Math.max(Math.abs(vLong), 1.45);
      const slipRatio = THREE.MathUtils.clamp(
        (wheelSurfaceSpeed - vLong) / denom,
        -2.5,
        2.5
      );
      const slipAngle = Math.atan2(vLat, Math.abs(vLong) + 0.9);

      w.slipRatio = slipRatio;
      w.slipAngleDeg = THREE.MathUtils.radToDeg(slipAngle);

      // Surface grip with mud-churn over-spin penalty
      const absSlip = Math.abs(slipRatio);
      const churnLoss =
        absSlip > 0.42
          ? Math.min(0.58, (absSlip - 0.42) * surfProps.overSpinPenalty)
          : 0;
      const mudDepthPenalty =
        surfProps.id === 'peat_bog'
          ? Math.min(0.36, rutDepth * 0.62)
          : surfProps.id === 'mud'
            ? Math.min(0.28, rutDepth * 0.55)
            : surfProps.id === 'sand' || surfProps.id === 'snow'
              ? Math.min(0.20, rutDepth * 0.45)
              : surfProps.id === 'clay'
                ? Math.min(0.24, rutDepth * 0.72)
                : 0;

      const mu =
        Math.max(0.16, surfProps.grip * (1 - churnLoss) * (1 - mudDepthPenalty)) *
        tuning.gripMultiplier;

      const effectiveLoad = Math.min(w.normalLoad, totalMass * GRAVITY * 0.9);
      const maxTireForce = effectiveLoad * mu;

      // Exact per-wheel effective chassis mass share (prevents stiff-tire overshoot on light rigs like ATV!)
      const wheelShareMass = Math.max(totalMass * 0.16, effectiveLoad / GRAVITY);

      // True brake lock check: if brakes are strong enough to stop both wheel spin & drive torque,
      // treat the wheel as locked (omega = 0) and solve longitudinal force via Coulomb static friction!
      const isWheelBrakeHeld =
        brakeTorque > 1 &&
        Math.abs((w.angularVelocity * effInertia) / dt + wheelDriveTorques[i]) <= brakeTorque &&
        Math.abs(vLong) < 1.25;

      // Pacejka-inspired longitudinal force curve (with exact impulse clamping to prevent oscillation!)
      let fLong = 0;
      let nextOmega = w.angularVelocity;

      if (isWheelBrakeHeld) {
        // Wheel is solidly locked by brakes / parking brake — zero spin, pure static road grip!
        nextOmega = 0;
        if (Math.abs(vLong) < 0.2) w.slipRatio = 0;
        const stopLongForce = (-vLong * wheelShareMass) / dt;
        fLong = THREE.MathUtils.clamp(stopLongForce * 0.65, -maxTireForce, maxTireForce);
      } else {
        // First predict unconstrained wheel angular velocity from drive & viscous drag
        const viscousC =
          (14 + rutDepth * 95 + waterDepth * 45) * (0.25 + 0.75 * massRatio);
        const omegaDrive =
          (w.angularVelocity + (wheelDriveTorques[i] / effInertia) * dt) /
          (1 + (viscousC * dt) / effInertia);

        // Compute slip from current/predicted wheel speed cleanly
        const predictedSlip = THREE.MathUtils.clamp(
          (omegaDrive * spec.radius - vLong) / denom,
          -2.5,
          2.5
        );
        const pacejkaLong = Math.sin(
          1.42 * Math.atan(surfProps.stiffness * predictedSlip * 0.52)
        );
        fLong = pacejkaLong * maxTireForce;

        // Implicit ground-reaction clamp: a tire rolling against stationary ground
        // can never generate enough force to reverse the wheel past freeRollingOmega in one step!
        const maxNoOvershootForce =
          (Math.abs(omegaDrive - freeRollingOmega) * effInertia) / (spec.radius * dt);
        const forceSign = Math.sign(fLong);
        const maxTireAndBodyForce = Math.min(
          maxTireForce,
          maxNoOvershootForce + (Math.abs(vLong) * wheelShareMass) / (dt * 4)
        );
        if (Math.abs(fLong) > maxTireAndBodyForce) {
          fLong = forceSign * maxTireAndBodyForce;
        }

        // Now integrate wheel angular velocity using the stabilized reaction torque!
        const torqueAfterTire =
          wheelDriveTorques[i] - fLong * spec.radius - w.angularVelocity * viscousC;
        const reqBrakeTorque = (w.angularVelocity * effInertia) / dt + torqueAfterTire;

        if (brakeTorque > 1 && Math.abs(reqBrakeTorque) <= brakeTorque) {
          nextOmega = 0;
        } else {
          const brakeDir = Math.sign(
            w.angularVelocity + (torqueAfterTire / effInertia) * dt || vLong || 1
          );
          const netTorque = torqueAfterTire - (brakeTorque > 1 ? brakeDir * brakeTorque : 0);
          nextOmega = w.angularVelocity + (netTorque / effInertia) * dt;

          // Final anti-overshoot snap: if undriven & unbraked and tire grip tried to flip
          // wheel past free-rolling speed, lock smoothly to free-rolling speed!
          if (
            Math.abs(wheelDriveTorques[i]) < 1 &&
            brakeTorque < 1 &&
            (w.angularVelocity - freeRollingOmega) * (nextOmega - freeRollingOmega) < 0
          ) {
            nextOmega = freeRollingOmega;
          }
        }
      }

      // Compute lateral grip force (exact impulse-clamped static friction at low speed,
      // smooth Pacejka slip-angle curve at speed — ZERO sideways self-sliding!)
      const pacejkaLat = -Math.sin(
        1.5 * Math.atan(surfProps.stiffness * Math.tan(slipAngle) * 0.46)
      );
      let fLat = pacejkaLat * maxTireForce * 1.08;
      const maxStopLat = (Math.abs(vLat) * wheelShareMass) / dt;
      if (Math.abs(vLat) < 1.35) {
        // Static friction holds the tire firmly in place instead of bouncing/drifting!
        const staticLat = (-vLat * wheelShareMass * 0.55) / dt;
        fLat = THREE.MathUtils.clamp(staticLat, -maxTireForce, maxTireForce);
      } else if (Math.abs(fLat) > maxStopLat) {
        fLat = Math.sign(fLat) * maxStopLat;
      }

      // Combined-slip friction circle clamping
      const combinedMag = Math.hypot(fLong, fLat);
      if (combinedMag > maxTireForce && combinedMag > 1e-4) {
        const scale = maxTireForce / combinedMag;
        fLong *= scale;
        fLat *= scale;
        w.gripUsed = 1.0;
      } else {
        w.gripUsed = maxTireForce > 1 ? combinedMag / maxTireForce : 0;
      }

      // Rolling resistance + mud sinkage viscous drag + river water drag
      const sinkDrag = rutDepth * surfProps.mudDrag * tuning.mudSoftness * (0.32 + 0.68 * massRatio);
      const waterDrag = waterDepth * 950 * (0.35 + 0.65 * massRatio);
      const rollResistMag =
        effectiveLoad * surfProps.rollingResistance +
        sinkDrag * Math.min(1, Math.abs(vLong) * 0.8 + 0.15) +
        waterDrag * Math.abs(vLong);
      const fRoll = THREE.MathUtils.clamp(
        -Math.tanh(vLong * 6.0) * rollResistMag,
        -(Math.abs(vLong) * wheelShareMass) / (dt * 2),
        (Math.abs(vLong) * wheelShareMass) / (dt * 2)
      );

      // Apply longitudinal tire force at contact patch, and lateral tire force at realistic
      // roll-center elevation (between contact patch and hub)
      const longForce = new THREE.Vector3().addScaledVector(wheelFwd, fLong + fRoll);
      this.addForceAtWorldPoint(longForce, w.worldContactPoint);

      const latForce = new THREE.Vector3().addScaledVector(wheelRight, fLat);
      const latApplyPoint = w.worldContactPoint.clone().lerp(w.worldHubPos, 0.58);
      this.addForceAtWorldPoint(latForce, latApplyPoint);

      w.angularVelocity = THREE.MathUtils.clamp(
        nextOmega,
        -maxGearWheelOmega,
        maxGearWheelOmega
      );
      w.spinAngle += w.angularVelocity * dt;

      // Real-time deformable mud / loose-dirt rut carving (heavier rigs dig deeper faster!)
      // Skip terrain deformation directly beneath rigid road ribbons / bridges / HQ apron
      const onRigidOverlay = w.surface === 'tarmac' || (wheelContacts[i].isRigidSurface ?? false);
      const minDigLoad = 260 * Math.max(0.25, massRatio);
      if (!onRigidOverlay && surfProps.maxSink > 0.005 && w.normalLoad > minDigLoad) {
        const wheelSpinSpeed = Math.abs(wheelSurfaceSpeed - vLong);
        const moveFactor = Math.min(1, Math.abs(vLong) * 0.15 + wheelSpinSpeed * 0.35);
        const weightFactor = 0.45 + 0.55 * massRatio;
        const digDelta =
          surfProps.digRate *
          tuning.mudSoftness *
          weightFactor *
          moveFactor *
          (0.18 + Math.min(1.6, absSlip * 0.9)) *
          dt *
          0.16;
        if (digDelta > 0.0001) {
          terrain.deformAt(
            w.worldContactPoint.x,
            w.worldContactPoint.z,
            digDelta,
            surfProps.maxSink * tuning.mudSoftness * (0.62 + 0.38 * massRatio)
          );
        }
      }
    }

    // 7. Mechanical Differential Lock synchronization (forces driven wheels to match RPM!)
    if (this.diffLock && drivenCount > 1) {
      let lockedAvg = 0;
      for (let i = 0; i < 4; i++) {
        if (this.isWheelDriven(i)) lockedAvg += this.wheels[i].angularVelocity;
      }
      lockedAvg /= drivenCount;
      const lockStiffness = Math.min(1, dt * 32);
      for (let i = 0; i < 4; i++) {
        if (this.isWheelDriven(i)) {
          this.wheels[i].angularVelocity = THREE.MathUtils.lerp(
            this.wheels[i].angularVelocity,
            lockedAvg,
            lockStiffness
          );
        }
      }
    }

    // 8. Chassis belly-out / high-centering / rock-scrape & rollover collision
    this.resolveChassisContacts(terrain, obstacles);
    if (nearbyTrunks.length > 0) {
      this.resolveTreeTrunkCollisions(nearbyTrunks, totalMass);
    }

    // 9. Aerodynamic & water body drag + gentle angular stabilization
    const speedSq = this.velocity.lengthSq();
    if (speedSq > 0.01) {
      const speed = Math.sqrt(speedSq);
      const aeroDrag = 0.65 * (0.45 + 0.55 * massRatio) * speedSq;
      this.forceAccum.addScaledVector(this.velocity, -aeroDrag / speed);
      this.tripKm += (speed * dt) / 1000;
    }

    if (this.inWater) {
      this.forceAccum.addScaledVector(this.velocity, -420 * (0.35 + 0.65 * massRatio));
      this.torqueAccum.addScaledVector(this.angularVelocity, -350 * (0.35 + 0.65 * massRatio));
    }

    this.torqueAccum.addScaledVector(this.angularVelocity, -140 * Math.max(0.25, massRatio));

    // 10. Semi-implicit Euler 6-DOF integration
    this.velocity.addScaledVector(this.forceAccum, dt / totalMass);

    // Clean auto-clutch & parking-brake static hold:
    // - When parking brake (P) is engaged at low speed with low/no throttle, lock the rig completely still!
    // - When coasting/braking to a stop on flat/gentle ground, eliminate tiny residual numerical creep.
    const currentSpeed = this.velocity.length();
    const groundedWheels = this.wheels.reduce((acc, w) => acc + (w.grounded ? 1 : 0), 0);
    const slopeSin = Math.abs(this.tmpForward.y);
    const isParkingHold = controls.handbrake && effectiveThrottle < 0.35 && currentSpeed < 1.6;
    const isHoldingStop = effectiveBrake > 0.08 || controls.handbrake;
    const flatEnoughToSettle = slopeSin < 0.08; // ~4.6° gentle grade

    if (groundedWheels >= 2 && isParkingHold) {
      this.velocity.x = 0;
      this.velocity.z = 0;
      this.angularVelocity.y *= 0.6;
      for (let i = 0; i < this.wheels.length; i++) {
        this.wheels[i].angularVelocity = 0;
        this.wheels[i].slipRatio = 0;
      }
    } else if (
      groundedWheels >= 2 &&
      effectiveThrottle < 0.04 &&
      (isHoldingStop ? currentSpeed < 0.7 : flatEnoughToSettle && currentSpeed < 0.42)
    ) {
      const stopDamp = Math.exp(-dt * (isHoldingStop ? 20 : 12));
      this.velocity.x *= stopDamp;
      this.velocity.z *= stopDamp;
      this.angularVelocity.y *= stopDamp;
      if (currentSpeed < 0.1) {
        this.velocity.x = 0;
        this.velocity.z = 0;
        for (let i = 0; i < this.wheels.length; i++) {
          this.wheels[i].angularVelocity = 0;
          this.wheels[i].slipRatio = 0;
        }
      }
    }

    this.position.addScaledVector(this.velocity, dt);

    const invQuat = this.tmpQuat.copy(this.quaternion).invert();
    const localTorque = this.tmpVec1.copy(this.torqueAccum).applyQuaternion(invQuat);
    localTorque.multiply(this.invInertiaLocal);
    const worldAngAccel = localTorque.applyQuaternion(this.quaternion);
    this.angularVelocity.addScaledVector(worldAngAccel, dt);
    this.angularVelocity.clampLength(0, 6.5);

    const wx = this.angularVelocity.x;
    const wy = this.angularVelocity.y;
    const wz = this.angularVelocity.z;
    const q = this.quaternion;
    const dqX = 0.5 * (wx * q.w + wy * q.z - wz * q.y);
    const dqY = 0.5 * (wy * q.w + wz * q.x - wx * q.z);
    const dqZ = 0.5 * (wz * q.w + wx * q.y - wy * q.x);
    const dqW = 0.5 * (-wx * q.x - wy * q.y - wz * q.z);
    q.x += dqX * dt;
    q.y += dqY * dt;
    q.z += dqZ * dt;
    q.w += dqW * dt;
    q.normalize();

    // Soft world boundary
    const maxCoord = terrain.halfSize - 10;
    if (Math.abs(this.position.x) > maxCoord) {
      this.position.x = Math.sign(this.position.x) * maxCoord;
      this.velocity.x *= -0.25;
    }
    if (Math.abs(this.position.z) > maxCoord) {
      this.position.z = Math.sign(this.position.z) * maxCoord;
      this.velocity.z *= -0.25;
    }

    // 11. Update telemetry snapshot
    this.updateTelemetry(controls);
  }

  private applyAntiRollBar(leftIdx: number, rightIdx: number, stiffness: number): void {
    const wL = this.wheels[leftIdx];
    const wR = this.wheels[rightIdx];
    // When left wheel is more compressed (diff > 0), push UP on left and DOWN on right to level the vehicle!
    const diff = wL.compression - wR.compression;
    const arbForce = diff * stiffness;

    if (wL.grounded) {
      this.addForceAtWorldPoint(
        this.tmpVec1.copy(this.tmpUp).multiplyScalar(arbForce),
        wL.worldContactPoint
      );
    }
    if (wR.grounded) {
      this.addForceAtWorldPoint(
        this.tmpVec1.copy(this.tmpUp).multiplyScalar(-arbForce),
        wR.worldContactPoint
      );
    }
  }

  private resolveChassisContacts(
    terrain: TerrainSystem,
    obstacles: ObstacleSystem
  ): void {
    const worldCom = this.tmpVec4
      .copy(this.config.comOffset)
      .applyQuaternion(this.quaternion)
      .add(this.position);

    for (let i = 0; i < this.chassisProbePoints.length; i++) {
      const worldPt = this.tmpVec1
        .copy(this.chassisProbePoints[i])
        .applyQuaternion(this.quaternion)
        .add(this.position);

      const t = terrain.sample(worldPt.x, worldPt.z);
      const obs = obstacles.sampleSurfaceAbove(worldPt.x, worldPt.z, t.height);
      const surfY = obs ? obs.height : t.height;
      const surfN = obs ? obs.normal : t.normal;

      const penetration = surfY - worldPt.y;
      if (penetration > 0) {
        if (i < 2) this.bellyDragActive = true;

        const r = this.tmpVec2.copy(worldPt).sub(worldCom);
        const vPt = new THREE.Vector3()
          .copy(this.angularVelocity)
          .cross(r)
          .add(this.velocity);

        const vn = vPt.dot(surfN);
        const massScale = this.config.mass / 1920;
        const normalForceMag = Math.max(
          0,
          penetration * 68000 * massScale - vn * 6200 * massScale
        );
        const force = new THREE.Vector3().copy(surfN).multiplyScalar(normalForceMag);

        const vTan = vPt.clone().addScaledVector(surfN, -vn);
        const tanSpeed = vTan.length();
        if (tanSpeed > 0.05) {
          const bellyMu =
            t.surface === 'peat_bog'
              ? 1.05
              : t.surface === 'mud'
                ? 0.85
                : t.surface === 'clay' || t.surface === 'snow'
                  ? 0.42
                  : 0.55;
          force.addScaledVector(vTan, (-normalForceMag * bellyMu) / tanSpeed);
        }

        this.addForceAtWorldPoint(force, worldPt);
      }
    }
  }

  /**
   * Solid cylindrical tree trunk collisions! Trees stay 100% physically solid even when
   * faded transparent for camera visibility. Uses multi-disc checks along the chassis
   * length so corners scrape, deflect, or stop naturally instead of clipping through trunks.
   */
  private resolveTreeTrunkCollisions(trunks: TreeCollider[], totalMass: number): void {
    const he = this.config.chassisHalfExtents;
    const discRadius = he.x * 0.96;
    const probeOffsetsZ = [he.z - discRadius * 0.55, 0, -(he.z - discRadius * 0.55)];
    const invMass = 1 / Math.max(100, totalMass);
    const massScale = totalMass / 1920;

    for (let t = 0; t < trunks.length; t++) {
      const tr = trunks[t];
      // Skip if vehicle is completely above canopy trunk height
      if (this.position.y > tr.baseY + tr.height + 1.0) continue;

      for (let p = 0; p < probeOffsetsZ.length; p++) {
        const localZ = probeOffsetsZ[p];
        const px = this.position.x + this.tmpForward.x * localZ;
        const pz = this.position.z + this.tmpForward.z * localZ;

        const dx = px - tr.x;
        const dz = pz - tr.z;
        const minDist = discRadius + tr.radius;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-4 ? dx / dist : 1;
          const nz = dist > 1e-4 ? dz / dist : 0;
          const overlap = minDist - dist;

          // Position separation so the chassis never tunnels inside the solid bark
          this.position.x += nx * overlap * 0.92;
          this.position.z += nz * overlap * 0.92;

          // Velocity impulse along horizontal collision normal with moderate bark restitution
          const rX = px - this.position.x;
          const rZ = pz - this.position.z;
          const vPtX = this.velocity.x + this.angularVelocity.y * rZ;
          const vPtZ = this.velocity.z - this.angularVelocity.y * rX;
          const vn = vPtX * nx + vPtZ * nz;

          if (vn < 0) {
            const impactSpeed = -vn;
            const restitution = impactSpeed > 3.5 ? 0.22 : 0.08;
            const impulseMag = (1 + restitution) * impactSpeed / (invMass + 0.00018 / Math.max(0.25, massScale));
            const jx = nx * impulseMag;
            const jz = nz * impulseMag;

            this.velocity.x += jx * invMass;
            this.velocity.z += jz * invMass;

            // Gentle yaw deflection torque when clipping a trunk off-center
            const yawTorque = (rZ * jx - rX * jz) * 0.00038 / Math.max(0.3, massScale);
            this.angularVelocity.y += THREE.MathUtils.clamp(yawTorque, -1.6, 1.6);

            // Mild lateral bark friction
            const tx = -nz;
            const tz = nx;
            const vt = vPtX * tx + vPtZ * tz;
            const fric = -vt * 0.14;
            this.velocity.x += tx * fric;
            this.velocity.z += tz * fric;

            const intensity = THREE.MathUtils.clamp(impactSpeed / 14, 0, 1);
            if (intensity > this.lastImpactIntensity) {
              this.lastImpactIntensity = intensity;
            }
          }
          break; // One disc resolve per trunk per substep keeps impulse smooth
        }
      }
    }
  }

  private updateTelemetry(controls: ControlState): void {
    this.telemetry.speedKmh = this.velocity.length() * 3.6;
    this.telemetry.rpm = this.rpm;
    this.telemetry.gear = this.gear;
    this.telemetry.driveMode = this.driveMode;
    this.telemetry.diffLock = this.diffLock;
    this.telemetry.handbrake = controls.handbrake;
    this.telemetry.throttle = controls.throttle;
    this.telemetry.brake = controls.brake;
    this.telemetry.steer = this.steerAngle / this.config.maxSteerAngle;
    this.telemetry.bellyDragActive = this.bellyDragActive;
    this.telemetry.inWater = this.inWater;
    this.telemetry.autoTransmission = this.autoTransmission;
    this.telemetry.headlightsOn = this.headlightsOn;
    this.telemetry.tripKm = this.tripKm;
    this.telemetry.fuelPct = this.fuelPct;
    this.telemetry.turboBoost = this.turboBoost;
    this.telemetry.engineLoad = this.engineLoad;

    this.telemetry.pitchDeg = THREE.MathUtils.radToDeg(
      Math.asin(THREE.MathUtils.clamp(this.tmpForward.y, -1, 1))
    );
    this.telemetry.rollDeg = THREE.MathUtils.radToDeg(
      Math.asin(THREE.MathUtils.clamp(this.tmpRight.y, -1, 1))
    );

    for (let i = 0; i < this.wheels.length; i++) {
      const src = this.wheels[i];
      const dst = this.telemetry.wheels[i];
      dst.grounded = src.grounded;
      dst.surface = src.surface;
      dst.compression = src.compression;
      dst.suspensionLength = src.suspensionLength;
      dst.normalLoad = src.normalLoad;
      dst.slipRatio = src.slipRatio;
      dst.slipAngleDeg = src.slipAngleDeg;
      dst.gripUsed = src.gripUsed;
      dst.sinkDepth = src.sinkDepth;
      dst.angularVelocity = src.angularVelocity;
      dst.steerAngle = src.steerAngle;
      dst.inWaterDepth = src.inWaterDepth;
    }
  }
}
