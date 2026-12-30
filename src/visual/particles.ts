import * as THREE from 'three';
import { VehiclePhysics } from '../physics/vehiclePhysics';
import { SURFACES } from '../world/surfaces';

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 220;

/**
 * Lightweight stylized low-poly particle puffs for mud clods, gravel dust,
 * braided-river water splash, and subtle diesel exhaust.
 */
export class ParticleSystem {
  public readonly mesh: THREE.InstancedMesh;
  private readonly particles: Particle[] = [];
  private cursor = 0;
  private readonly dummy = new THREE.Object3D();
  private emitAccum = 0;

  constructor() {
    const geo = new THREE.DodecahedronGeometry(0.18, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      flatShading: true,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(0, -500, 0),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 1,
        size: 0.001,
        color: new THREE.Color(0xffffff),
      });
      this.dummy.position.set(0, -500, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, new THREE.Color(0xffffff));
    }
  }

  private spawn(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    colorHex: number,
    size: number,
    maxAge: number
  ): void {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.age = 0;
    p.maxAge = maxAge;
    p.size = size;
    p.color.setHex(colorHex);
    this.mesh.setColorAt(this.cursor === 0 ? MAX_PARTICLES - 1 : this.cursor - 1, p.color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  public update(dt: number, physics: VehiclePhysics): void {
    const tel = physics.telemetry;
    this.emitAccum += dt;

    if (this.emitAccum >= 0.04) {
      this.emitAccum = 0;

      // Wheel spray / mud roost / gravel dust
      for (let i = 0; i < tel.wheels.length; i++) {
        const w = tel.wheels[i];
        if (!w.grounded) continue;

        const spinIntensity = Math.abs(w.slipRatio) * 0.9 + Math.abs(w.angularVelocity) * 0.06;
        const isLooseOrWet =
          w.surface === 'mud' ||
          w.surface === 'peat_bog' ||
          w.surface === 'clay' ||
          w.surface === 'sand' ||
          w.surface === 'snow' ||
          w.inWaterDepth > 0.08;
        if (spinIntensity > (isLooseOrWet ? 0.32 : 0.75)) {
          const color =
            w.inWaterDepth > 0.08
              ? 0xdcf2f8
              : SURFACES[w.surface].particleColor;
          const kickVel = new THREE.Vector3(
            (Math.random() - 0.5) * 2.2,
            1.2 + Math.random() * 2.4 * Math.min(1.6, spinIntensity),
            (Math.random() - 0.5) * 2.2
          );
          const spawnPos = w.worldContactPoint.clone();
          spawnPos.y += 0.12;
          this.spawn(
            spawnPos,
            kickVel,
            color,
            isLooseOrWet ? 0.72 + Math.random() * 0.65 : 0.8 + Math.random() * 0.7,
            isLooseOrWet ? 0.55 + Math.random() * 0.35 : 0.7 + Math.random() * 0.45
          );
        }
      }

      // Subtle dark diesel exhaust puff under throttle
      if (tel.throttle > 0.25 && Math.random() < 0.55) {
        const exhaustPos = new THREE.Vector3(-0.62, 0.12, -2.35)
          .applyQuaternion(physics.quaternion)
          .add(physics.position);
        const exhaustVel = new THREE.Vector3(
          (Math.random() - 0.5) * 0.6,
          0.9 + Math.random() * 0.6,
          (Math.random() - 0.5) * 0.6
        );
        this.spawn(exhaustPos, exhaustVel, 0x454a4f, 0.55 + tel.throttle * 0.5, 0.75);
      }
    }

    // Integrate active particles
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.dummy.position.set(0, -500, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      p.vel.y -= 5.2 * dt;
      p.pos.addScaledVector(p.vel, dt);

      const lifeT = p.age / p.maxAge;
      const s = p.size * (1 - lifeT * 0.85);
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(p.age * 3, p.age * 2, 0);
      this.dummy.scale.setScalar(Math.max(0.01, s));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
