import * as THREE from 'three';
import { VehicleConfig } from '../types';

export function createUteConfig(): VehicleConfig {
  // Classic 1980s/90s NZ Backcountry 4x4 Flatbed Ute ("Southern Cruiser 2.8D")
  // Coordinate convention: +X = left, +Y = up, +Z = forward
  const halfTrack = 0.86;
  const frontZ = 1.48;
  const rearZ = -1.46;
  const attachY = 0.18;

  return {
    id: 'ute',
    name: 'Southern Cruiser 2.8D',
    shortName: '4x4 Ute',
    description: 'Heavy-duty NZ flatbed ute. Massive torque & 600 kg tray for extreme backcountry freight.',
    price: 4200,
    maxCargoKg: 600,
    bodyStyle: 'ute',
    engineSoundProfile: 'diesel',
    maxRpmDisplay: 5000,
    mass: 1920,
    chassisHalfExtents: new THREE.Vector3(0.92, 0.46, 2.38),
    comOffset: new THREE.Vector3(0, -0.14, 0.08),
    frontAntiRoll: 10200,
    rearAntiRoll: 7800,
    maxSteerAngle: THREE.MathUtils.degToRad(36),
    steerSpeed: 4.8,

    idleRpm: 750,
    redlineRpm: 4600,
    peakTorque: 365,
    engineBrakeTorque: 95,
    transmissionType: 'geared',
    gearRatios: [-3.95, 4.15, 2.48, 1.56, 1.06, 0.82],
    finalDrive: 4.35,
    lowRangeMultiplier: 2.45,

    brakeTorqueFront: 2400,
    brakeTorqueRear: 1650,
    handbrakeTorque: 3400,

    tuning: {
      gripMultiplier: 1.0,
      mudSoftness: 1.0,
      suspensionStiffness: 1.0,
      dampingMultiplier: 1.0,
      engineTorqueMultiplier: 1.0,
    },

    wheels: [
      {
        id: 'FL',
        label: 'Front Left',
        localPos: new THREE.Vector3(halfTrack, attachY, frontZ),
        isFront: true,
        isLeft: true,
        radius: 0.42,
        width: 0.29,
        restLength: 0.56,
        maxTravel: 0.44,
        springRate: 42750,
        bumpDamping: 3900,
        reboundDamping: 5350,
        inertia: 2.4,
      },
      {
        id: 'FR',
        label: 'Front Right',
        localPos: new THREE.Vector3(-halfTrack, attachY, frontZ),
        isFront: true,
        isLeft: false,
        radius: 0.42,
        width: 0.29,
        restLength: 0.56,
        maxTravel: 0.44,
        springRate: 42750,
        bumpDamping: 3900,
        reboundDamping: 5350,
        inertia: 2.4,
      },
      {
        id: 'RL',
        label: 'Rear Left',
        localPos: new THREE.Vector3(halfTrack, attachY, rearZ),
        isFront: false,
        isLeft: true,
        radius: 0.42,
        width: 0.31,
        restLength: 0.58,
        maxTravel: 0.46,
        springRate: 45000,
        bumpDamping: 4150,
        reboundDamping: 5750,
        inertia: 2.6,
      },
      {
        id: 'RR',
        label: 'Rear Right',
        localPos: new THREE.Vector3(-halfTrack, attachY, rearZ),
        isFront: false,
        isLeft: false,
        radius: 0.42,
        width: 0.31,
        restLength: 0.58,
        maxTravel: 0.46,
        springRate: 45000,
        bumpDamping: 4150,
        reboundDamping: 5750,
        inertia: 2.6,
      },
    ],
  };
}

export function createQuadAtvConfig(): VehicleConfig {
  // Nimble NZ Farm / Backcountry 4x4 Quad Bike ("Highland 500 4x4 ATV")
  // Lightweight, short wheelbase, soft nimble suspension, floats over mud & climbs steep ridges
  const halfTrack = 0.57;
  const frontZ = 0.68;
  const rearZ = -0.66;
  const attachY = 0.14;

  return {
    id: 'atv',
    name: 'Highland 500 4x4 ATV',
    shortName: 'Quad ATV',
    description: 'Nimble starter 4x4 quad bike. Floats over mud and squeezes down narrow forest tracks (120 kg rack).',
    price: 0,
    maxCargoKg: 120,
    bodyStyle: 'atv',
    engineSoundProfile: 'atv_single',
    maxRpmDisplay: 8000,
    mass: 365,
    chassisHalfExtents: new THREE.Vector3(0.56, 0.32, 1.04),
    comOffset: new THREE.Vector3(0, -0.10, 0.02),
    frontAntiRoll: 1800,
    rearAntiRoll: 1575,
    maxSteerAngle: THREE.MathUtils.degToRad(41),
    steerSpeed: 6.4,

    idleRpm: 1200,
    redlineRpm: 7200,
    peakTorque: 56, // Punchy 500cc single-cylinder utility ATV
    engineBrakeTorque: 22,
    transmissionType: 'cvt',
    cvtRatioMin: 0.86,
    cvtRatioMax: 3.95,
    cvtShiftRpm: 5200,
    gearRatios: [-3.8, 3.95],
    finalDrive: 4.5,
    lowRangeMultiplier: 2.25,

    brakeTorqueFront: 580,
    brakeTorqueRear: 460,
    handbrakeTorque: 850,

    tuning: {
      gripMultiplier: 1.0,
      mudSoftness: 1.0,
      suspensionStiffness: 1.0,
      dampingMultiplier: 1.0,
      engineTorqueMultiplier: 1.0,
    },

    wheels: [
      {
        id: 'FL',
        label: 'Front Left',
        localPos: new THREE.Vector3(halfTrack, attachY, frontZ),
        isFront: true,
        isLeft: true,
        radius: 0.31,
        width: 0.24,
        restLength: 0.42,
        maxTravel: 0.32,
        springRate: 9600,
        bumpDamping: 880,
        reboundDamping: 1170,
        inertia: 0.72,
      },
      {
        id: 'FR',
        label: 'Front Right',
        localPos: new THREE.Vector3(-halfTrack, attachY, frontZ),
        isFront: true,
        isLeft: false,
        radius: 0.31,
        width: 0.24,
        restLength: 0.42,
        maxTravel: 0.32,
        springRate: 9600,
        bumpDamping: 880,
        reboundDamping: 1170,
        inertia: 0.72,
      },
      {
        id: 'RL',
        label: 'Rear Left',
        localPos: new THREE.Vector3(halfTrack, attachY, rearZ),
        isFront: false,
        isLeft: true,
        radius: 0.32,
        width: 0.28,
        restLength: 0.44,
        maxTravel: 0.34,
        springRate: 10350,
        bumpDamping: 950,
        reboundDamping: 1245,
        inertia: 0.84,
      },
      {
        id: 'RR',
        label: 'Rear Right',
        localPos: new THREE.Vector3(-halfTrack, attachY, rearZ),
        isFront: false,
        isLeft: false,
        radius: 0.32,
        width: 0.28,
        restLength: 0.44,
        maxTravel: 0.34,
        springRate: 10350,
        bumpDamping: 950,
        reboundDamping: 1245,
        inertia: 0.84,
      },
    ],
  };
}

export function createSsvConfig(): VehicleConfig {
  // Wide-stance Backcountry 4x4 Side-by-Side UTV ("Tussock 1000 SSV")
  // Plush long-travel shocks, wide track for off-camber stability, punchy 1000cc V-twin
  const halfTrack = 0.78;
  const frontZ = 1.08;
  const rearZ = -1.04;
  const attachY = 0.17;

  return {
    id: 'ssv',
    name: 'Tussock 1000 SSV',
    shortName: 'SSV 1000',
    description: 'Wide-stance side-by-side UTV with plush long-travel shocks and a 320 kg utility dump bed.',
    price: 1800,
    maxCargoKg: 320,
    bodyStyle: 'ssv',
    engineSoundProfile: 'ssv_twin',
    maxRpmDisplay: 8000,
    mass: 780,
    chassisHalfExtents: new THREE.Vector3(0.76, 0.38, 1.54),
    comOffset: new THREE.Vector3(0, -0.13, 0.0),
    frontAntiRoll: 4800,
    rearAntiRoll: 4200,
    maxSteerAngle: THREE.MathUtils.degToRad(39),
    steerSpeed: 5.6,

    idleRpm: 1150,
    redlineRpm: 7600,
    peakTorque: 122, // Revvy 1000cc twin
    engineBrakeTorque: 42,
    transmissionType: 'geared',
    gearRatios: [-4.0, 4.2, 2.65, 1.78, 1.25, 0.94],
    finalDrive: 4.4,
    lowRangeMultiplier: 2.35,

    brakeTorqueFront: 1250,
    brakeTorqueRear: 950,
    handbrakeTorque: 1800,

    tuning: {
      gripMultiplier: 1.0,
      mudSoftness: 1.0,
      suspensionStiffness: 1.0,
      dampingMultiplier: 1.0,
      engineTorqueMultiplier: 1.0,
    },

    wheels: [
      {
        id: 'FL',
        label: 'Front Left',
        localPos: new THREE.Vector3(halfTrack, attachY, frontZ),
        isFront: true,
        isLeft: true,
        radius: 0.36,
        width: 0.27,
        restLength: 0.54,
        maxTravel: 0.44,
        springRate: 18900,
        bumpDamping: 1770,
        reboundDamping: 2380,
        inertia: 1.35,
      },
      {
        id: 'FR',
        label: 'Front Right',
        localPos: new THREE.Vector3(-halfTrack, attachY, frontZ),
        isFront: true,
        isLeft: false,
        radius: 0.36,
        width: 0.27,
        restLength: 0.54,
        maxTravel: 0.44,
        springRate: 18900,
        bumpDamping: 1770,
        reboundDamping: 2380,
        inertia: 1.35,
      },
      {
        id: 'RL',
        label: 'Rear Left',
        localPos: new THREE.Vector3(halfTrack, attachY, rearZ),
        isFront: false,
        isLeft: true,
        radius: 0.36,
        width: 0.29,
        restLength: 0.56,
        maxTravel: 0.46,
        springRate: 20100,
        bumpDamping: 1890,
        reboundDamping: 2500,
        inertia: 1.48,
      },
      {
        id: 'RR',
        label: 'Rear Right',
        localPos: new THREE.Vector3(-halfTrack, attachY, rearZ),
        isFront: false,
        isLeft: false,
        radius: 0.36,
        width: 0.29,
        restLength: 0.56,
        maxTravel: 0.46,
        springRate: 20100,
        bumpDamping: 1890,
        reboundDamping: 2500,
        inertia: 1.48,
      },
    ],
  };
}

export function createVehiclePresets(): VehicleConfig[] {
  return [createUteConfig(), createQuadAtvConfig(), createSsvConfig()];
}

// Keep backward-compatible default export helper
export const createDefaultVehicleConfig = createUteConfig;

/** Normalized engine torque curve scaled to each engine's redline (0..1 of peakTorque) */
export function sampleEngineTorqueFactor(
  rpm: number,
  redlineRpm: number,
  isDiesel = true
): number {
  const n = THREE.MathUtils.clamp(rpm / redlineRpm, 0, 1.1);
  if (isDiesel) {
    // Low-end diesel plateau
    if (n < 0.16) return 0.45;
    if (n < 0.38) return 0.45 + ((n - 0.16) / 0.22) * 0.55;
    if (n < 0.65) return 1.0;
    if (n < 0.90) return 1.0 - ((n - 0.65) / 0.25) * 0.28;
    if (n < 1.0) return 0.72 - ((n - 0.90) / 0.10) * 0.45;
    return 0.1;
  }
  // Petrol single / V-twin ATV & SSV powerband (strong mid-to-upper rev pull)
  if (n < 0.18) return 0.42;
  if (n < 0.48) return 0.42 + ((n - 0.18) / 0.30) * 0.58;
  if (n < 0.78) return 1.0;
  if (n < 0.96) return 1.0 - ((n - 0.78) / 0.18) * 0.20;
  return 0.15;
}
