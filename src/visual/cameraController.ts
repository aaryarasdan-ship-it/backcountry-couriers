import * as THREE from 'three';
import { TerrainSystem } from '../world/terrain';

export interface CameraPreset {
  name: string;
  fov: number;
  distance: number;
  pitchRad: number;
  lookAhead: number;
}

const PRESETS: CameraPreset[] = [
  {
    name: 'Art of Rally Diorama',
    fov: 38,
    distance: 20.5,
    pitchRad: THREE.MathUtils.degToRad(34),
    lookAhead: 2.2,
  },
  {
    name: 'Offroad Chase',
    fov: 48,
    distance: 11.5,
    pitchRad: THREE.MathUtils.degToRad(22),
    lookAhead: 1.5,
  },
  {
    name: 'Rock Crawl Low',
    fov: 52,
    distance: 7.8,
    pitchRad: THREE.MathUtils.degToRad(14),
    lookAhead: 0.8,
  },
];

/**
 * Elevated stylized "art of rally" telephoto camera with completely free 360° orbit,
 * pitch adjustment, scroll zoom, and smooth ground-clearance protection.
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  private presetIndex = 0;

  // Spherical orbit angles relative to world space (user can spin freely around car!)
  private azimuthRad = Math.PI * 1.25;
  private targetAzimuthRad = Math.PI * 1.25;
  private pitchRad = PRESETS[0].pitchRad;
  private targetPitchRad = PRESETS[0].pitchRad;
  private distance = PRESETS[0].distance;
  private targetDistance = PRESETS[0].distance;
  private currentFov = PRESETS[0].fov;

  private readonly smoothedTarget = new THREE.Vector3();
  private initialized = false;

  // Mouse drag state
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private userHasOrbited = false;
  public autoFollowBehind = false;

  constructor(canvas: HTMLCanvasElement) {
    this.camera = new THREE.PerspectiveCamera(
      PRESETS[0].fov,
      window.innerWidth / window.innerHeight,
      0.3,
      2600
    );

    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('dblclick', () => {
      this.userHasOrbited = false;
    });

    window.addEventListener('resize', this.onResize);
  }

  public get presetName(): string {
    return PRESETS[this.presetIndex].name;
  }

  public cyclePreset(): void {
    this.presetIndex = (this.presetIndex + 1) % PRESETS.length;
    const p = PRESETS[this.presetIndex];
    this.targetDistance = p.distance;
    this.targetPitchRad = p.pitchRad;
  }

  public recenterBehind(vehicleQuat: THREE.Quaternion): void {
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(vehicleQuat);
    // Camera sits behind vehicle (-fwd)
    this.targetAzimuthRad = Math.atan2(-fwd.x, -fwd.z);
    this.userHasOrbited = false;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button === 0 || e.button === 2) {
      this.isDragging = true;
      this.userHasOrbited = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.targetAzimuthRad -= dx * 0.0065;
    this.targetPitchRad = THREE.MathUtils.clamp(
      this.targetPitchRad + dy * 0.0055,
      THREE.MathUtils.degToRad(10),
      THREE.MathUtils.degToRad(74)
    );
  };

  private onPointerUp = (): void => {
    this.isDragging = false;
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.targetDistance = THREE.MathUtils.clamp(
      this.targetDistance + e.deltaY * 0.015,
      6.0,
      44.0
    );
  };

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  };

  public update(
    dt: number,
    vehiclePos: THREE.Vector3,
    vehicleVel: THREE.Vector3,
    vehicleQuat: THREE.Quaternion,
    terrain: TerrainSystem
  ): void {
    const preset = PRESETS[this.presetIndex];

    // Smoothly interpolate FOV on preset changes
    if (Math.abs(this.currentFov - preset.fov) > 0.05) {
      this.currentFov = THREE.MathUtils.lerp(this.currentFov, preset.fov, Math.min(1, dt * 6));
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Optional gentle auto-follow behind the car if user hasn't locked a manual angle
    if (this.autoFollowBehind && !this.isDragging && !this.userHasOrbited) {
      const speed = Math.hypot(vehicleVel.x, vehicleVel.z);
      if (speed > 1.2) {
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(vehicleQuat);
        const desiredAz = Math.atan2(-fwd.x, -fwd.z);
        const diff = Math.atan2(
          Math.sin(desiredAz - this.targetAzimuthRad),
          Math.cos(desiredAz - this.targetAzimuthRad)
        );
        this.targetAzimuthRad += diff * Math.min(1, dt * 1.8);
      }
    }

    const smooth = Math.min(1, dt * 10);
    this.azimuthRad += (this.targetAzimuthRad - this.azimuthRad) * smooth;
    this.pitchRad += (this.targetPitchRad - this.pitchRad) * smooth;
    this.distance += (this.targetDistance - this.distance) * smooth;

    // Velocity look-ahead target (signature art-of-rally feel)
    const lookTarget = new THREE.Vector3(
      vehiclePos.x + THREE.MathUtils.clamp(vehicleVel.x * 0.25, -4, 4) * (preset.lookAhead / 2),
      vehiclePos.y + 0.85,
      vehiclePos.z + THREE.MathUtils.clamp(vehicleVel.z * 0.25, -4, 4) * (preset.lookAhead / 2)
    );

    if (!this.initialized) {
      this.smoothedTarget.copy(lookTarget);
      this.initialized = true;
    } else {
      this.smoothedTarget.lerp(lookTarget, Math.min(1, dt * 8.5));
    }

    // Spherical offset around smoothed target
    const horizDist = Math.cos(this.pitchRad) * this.distance;
    const vertDist = Math.sin(this.pitchRad) * this.distance;
    const camX = this.smoothedTarget.x + Math.sin(this.azimuthRad) * horizDist;
    const camZ = this.smoothedTarget.z + Math.cos(this.azimuthRad) * horizDist;
    let camY = this.smoothedTarget.y + vertDist;

    // Keep camera comfortably above terrain hills
    const groundY = terrain.sample(camX, camZ).height;
    if (camY < groundY + 1.4) {
      camY = groundY + 1.4;
    }

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.smoothedTarget);
  }
}
