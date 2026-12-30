import * as THREE from 'three';

export type SurfaceType =
  | 'tarmac'
  | 'gravel'
  | 'loose_dirt'
  | 'grass'
  | 'mud'
  | 'peat_bog'
  | 'clay'
  | 'sand'
  | 'scree'
  | 'snow'
  | 'water_bed'
  | 'rock';

export type DriveMode = '2H' | '4H' | '4L';

export type VehicleBodyStyle = 'ute' | 'atv' | 'ssv';

export type EngineSoundProfile = 'diesel' | 'atv_single' | 'ssv_twin';

export type TransmissionType = 'geared' | 'cvt';

export interface SurfaceProperties {
  id: SurfaceType;
  label: string;
  colorHex: number;
  /** Peak longitudinal/lateral friction coefficient */
  grip: number;
  /** Pacejka stiffness factor (how quickly grip builds with slip) */
  stiffness: number;
  /** How much grip drops when spinning wildly (0 = steady, 0.65 = mud-churn penalty) */
  overSpinPenalty: number;
  /** Base rolling resistance coefficient */
  rollingResistance: number;
  /** Maximum rut/sink depth in meters */
  maxSink: number;
  /** How fast spinning wheels dig into this surface */
  digRate: number;
  /** Viscous drag per meter of wheel sink depth */
  mudDrag: number;
  /** Surface micro-bumpiness amplitude in meters */
  roughness: number;
  /** Particle color for spray/dust */
  particleColor: number;
}

export interface WheelSpec {
  id: string;
  label: string;
  /** Local attachment point on chassis (x: right, y: up, z: forward) */
  localPos: THREE.Vector3;
  isFront: boolean;
  isLeft: boolean;
  radius: number;
  width: number;
  restLength: number;
  maxTravel: number;
  springRate: number;
  bumpDamping: number;
  reboundDamping: number;
  inertia: number;
}

export interface VehicleConfig {
  id: string;
  name: string;
  shortName: string;
  description: string;
  price: number;
  maxCargoKg: number;
  bodyStyle: VehicleBodyStyle;
  engineSoundProfile: EngineSoundProfile;
  maxRpmDisplay: number;
  mass: number;
  /** Half-extents of chassis collision box (width/2, height/2, length/2) */
  chassisHalfExtents: THREE.Vector3;
  /** Local center-of-mass offset (lower Y = more stable on side-slopes) */
  comOffset: THREE.Vector3;
  /** Anti-roll bar stiffness (N/m) for front and rear axles */
  frontAntiRoll: number;
  rearAntiRoll: number;
  /** Max steering angle in radians */
  maxSteerAngle: number;
  /** Steering speed (rad/s) */
  steerSpeed: number;
  /** Engine parameters */
  idleRpm: number;
  redlineRpm: number;
  peakTorque: number;
  engineBrakeTorque: number;
  /** Gear ratios: index 0 = Reverse, 1..5 = Forward */
  gearRatios: number[];
  transmissionType: TransmissionType;
  cvtRatioMin?: number;
  cvtRatioMax?: number;
  cvtShiftRpm?: number;
  finalDrive: number;
  lowRangeMultiplier: number;
  /** Max brake torque per wheel (Nm) */
  brakeTorqueFront: number;
  brakeTorqueRear: number;
  handbrakeTorque: number;
  /** Tuning multipliers adjustable live in HUD */
  tuning: {
    gripMultiplier: number;
    mudSoftness: number;
    suspensionStiffness: number;
    dampingMultiplier: number;
    engineTorqueMultiplier: number;
  };
  wheels: WheelSpec[];
}

export interface WheelTelemetry {
  id: string;
  label: string;
  grounded: boolean;
  surface: SurfaceType;
  compression: number; // 0..1
  suspensionLength: number;
  normalLoad: number; // Newtons
  slipRatio: number; // -1..1+
  slipAngleDeg: number;
  gripUsed: number; // 0..1
  sinkDepth: number; // meters
  angularVelocity: number; // rad/s
  steerAngle: number; // rad
  worldContactPoint: THREE.Vector3;
  worldHubPos: THREE.Vector3;
  inWaterDepth: number;
}

export interface VehicleTelemetry {
  speedKmh: number;
  rpm: number;
  gear: number; // -1 = R, 0 = N, 1..5 = forward
  driveMode: DriveMode;
  diffLock: boolean;
  handbrake: boolean;
  throttle: number;
  brake: number;
  steer: number;
  pitchDeg: number;
  rollDeg: number;
  bellyDragActive: boolean;
  inWater: boolean;
  autoTransmission: boolean;
  transmissionType: TransmissionType;
  headlightsOn: boolean;
  tripKm: number;
  fuelPct: number;
  turboBoost: number; // 0..1
  engineLoad: number; // 0..1
  wheels: WheelTelemetry[];
}

export interface TestZone {
  id: string;
  name: string;
  description: string;
  position: THREE.Vector3;
  headingRad: number;
}

export type TrailDifficulty = 'road' | 'dirt' | 'mud' | 'extreme';

export interface ClientLocation {
  id: string;
  name: string;
  region: string;
  difficulty: TrailDifficulty;
  position: THREE.Vector3;
  dropoffPos: THREE.Vector3;
  yaw: number;
  style: 'cabin' | 'homestead' | 'lookout' | 'store' | 'sawmill' | 'barn' | 'station' | 'camp';
}

export interface DeliveryContract {
  id: string;
  clientId: string;
  clientName: string;
  region: string;
  difficulty: TrailDifficulty;
  cargoName: string;
  cargoWeightKg: number;
  distanceMeters: number;
  payout: number;
}

export interface VehicleUpgrades {
  engine: number;     // 0..3
  tires: number;      // 0..3
  suspension: number; // 0..3
  cargo: number;      // 0..2
}

export interface VehicleCustomisation {
  paintColor: number; // hex color
  rimColor: number;   // hex color
  upgrades: VehicleUpgrades;
}

export interface CompanyState {
  cash: number;
  ownedVehicleIds: string[];
  activeVehicleId: string;
  completedDeliveries: number;
  totalEarned: number;
  customisations: Record<string, VehicleCustomisation>;
}
