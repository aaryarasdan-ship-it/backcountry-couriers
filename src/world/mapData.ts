import * as THREE from 'three';
import { ClientLocation, SurfaceType } from '../types';

export interface RoadPath {
  id: string;
  name: string;
  surface: SurfaceType;
  halfWidth: number;
  /** True for sealed highway / graded gravel main roads */
  isMainRoad: boolean;
  /** Optional explicit heights (e.g., horizontal mountain switchback shelves) */
  points: Array<[number, number]>;
}

export interface BakedPathSample {
  x: number;
  z: number;
  y: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  distAlong: number;
}

export interface BakedPath {
  def: RoadPath;
  samples: BakedPathSample[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  totalLength: number;
}

export interface StreamDef {
  id: string;
  name: string;
  halfWidth: number;
  depth: number;
  /** [x, z] centerline control points (ordered upstream -> downstream!) */
  points: Array<[number, number]>;
}

export interface BakedStreamSample {
  x: number;
  z: number;
  waterY: number;
  bedY: number;
  halfWidth: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  distAlong: number;
}

export interface BakedStream {
  def: StreamDef;
  samples: BakedStreamSample[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface TerrainZoneDef {
  x: number;
  z: number;
  rx: number;
  rz: number;
}

// === TRIPLED WORLD DIMENSIONS: 1800m × 1800m (9× previous area!) ===
export const WORLD_SIZE = 1800;
export const WORLD_HALF = WORLD_SIZE / 2;

// === HQ COMPLEX (Unified Garage & Delivery Depot facing south toward spawn) ===
export const HQ_CENTER = new THREE.Vector3(0, 0, -2);
export const HQ_SPAWN_POS = new THREE.Vector3(0, 1.0, 9.5);
export const HQ_SPAWN_YAW = Math.PI; // Facing north straight at Garage (left) & Depot (right)

export const HQ_ZONES = {
  garagePad: new THREE.Vector3(-7.0, 0, -3.5),
  garageRadius: 5.0,
  depotPad: new THREE.Vector3(7.0, 0, -3.5),
  depotRadius: 5.0,
  fuelPad: new THREE.Vector3(16.8, 0, -2.5),
  fuelRadius: 4.5,
};

// === 4 FLOWING RIVERS & ALPINE STREAMS (replaces old flat global lake plane!) ===
export const STREAM_DEFS: StreamDef[] = [
  // 1. Main Braided Valley River (flowing west -> east across the central lowlands)
  {
    id: 'waimak_river',
    name: 'Waimakariri Gorge River',
    halfWidth: 11.5,
    depth: 0.72,
    points: [
      [-860, -195],
      [-650, -148],
      [-430, -182],
      [-210, -132],
      [0, -154],
      [220, -118],
      [440, -162],
      [660, -124],
      [860, -148],
    ],
  },
  // 2. Fern Mountain Creek (alpine stream tumbling down from NE Tussock Range into main river)
  {
    id: 'fern_creek',
    name: 'Fern Mountain Creek',
    halfWidth: 4.8,
    depth: 0.45,
    points: [
      [540, -680],
      [490, -520],
      [445, -390],
      [395, -265],
      [355, -148],
    ],
  },
  // 3. Misty Pine Brook (forest stream winding north from southern hills toward highway culvert)
  {
    id: 'misty_brook',
    name: 'Misty Pine Brook',
    halfWidth: 4.2,
    depth: 0.42,
    points: [
      [-340, 740],
      [-305, 560],
      [-270, 395],
      [-285, 225],
      [-265, 65],
      [-245, -140],
    ],
  },
  // 4. West Glacier Headwater Stream (flows down eastern flank of Mt. Kauri into main river)
  {
    id: 'glacier_stream',
    name: 'Glacier Creek',
    halfWidth: 4.6,
    depth: 0.46,
    points: [
      [-510, -720],
      [-430, -550],
      [-345, -420],
      [-295, -280],
      [-260, -145],
    ],
  },
];

// === MAIN ROADS + DRIVABLE BACKCOUNTRY TRACKS + HORIZONTAL MOUNTAIN SWITCHBACKS ===
export const MAP_PATHS: RoadPath[] = [
  // 1. Main Sealed Highway (West-East valley artery passing directly south of HQ apron)
  {
    id: 'main_highway',
    name: 'State Highway 73',
    surface: 'tarmac',
    halfWidth: 5.2,
    isMainRoad: true,
    points: [
      [-740, 48],
      [-560, 78],
      [-370, 56],
      [-200, 34],
      [-60, 26],
      [0, 26],
      [95, 26],
      [255, 36],
      [420, 62],
      [590, 38],
      [740, 12],
    ],
  },
  // 2. North Valley Graded Gravel Road (north across timber bridge into high country junction)
  {
    id: 'north_gravel',
    name: 'North Valley Road',
    surface: 'gravel',
    halfWidth: 4.4,
    isMainRoad: true,
    points: [
      [0, 26],
      [6, -60],
      [14, -155],
      [24, -270],
      [42, -395],
      [28, -515],
    ],
  },
  // 3. South Valley Gravel Artery (runs south from HQ into the logging & farming valleys)
  {
    id: 'south_gravel',
    name: 'Beechwood Valley Road',
    surface: 'gravel',
    halfWidth: 4.2,
    isMainRoad: true,
    points: [
      [0, 26],
      [-18, 125],
      [16, 255],
      [48, 390],
      [24, 520],
      [72, 650],
    ],
  },

  // === EAST BACKCOUNTRY TRACKS ===
  // 4. Pine Hollow Farm Track (SE valley)
  {
    id: 'trail_pine_hollow',
    name: 'Pine Hollow Track',
    surface: 'loose_dirt',
    halfWidth: 3.3,
    isMainRoad: false,
    points: [
      [255, 36],
      [285, 130],
      [315, 245],
      [275, 355],
      [220, 445],
    ],
  },
  // 5. Old Sawmill Logging Trail (Deep SE, mostly dirt/gravel with short mud pocket)
  {
    id: 'trail_sawmill',
    name: 'Sawmill Logging Track',
    surface: 'loose_dirt',
    halfWidth: 3.4,
    isMainRoad: false,
    points: [
      [315, 245],
      [430, 285],
      [535, 365],
      [615, 480],
      [560, 610],
    ],
  },
  // 6. East River Flats (connects East Highway along sandbars across Fern Creek)
  {
    id: 'trail_east_flats',
    name: 'Fern Flats Track',
    surface: 'sand',
    halfWidth: 3.3,
    isMainRoad: false,
    points: [
      [420, 62],
      [455, -25],
      [415, -110],
      [355, -180],
      [255, -230],
      [145, -265],
      [24, -270],
    ],
  },
  // 7. Fern Creek Gorge Track (NE foothills leading into East Alps)
  {
    id: 'trail_fern_gorge',
    name: 'Fern Creek Track',
    surface: 'gravel',
    halfWidth: 3.2,
    isMainRoad: false,
    points: [
      [420, 62],
      [525, 25],
      [605, -75],
      [645, -205],
      [615, -345],
    ],
  },
  // 8. TUSSOCK RANGE HORIZONTAL SWITCHBACK TRAIL (wraps gently sideways up NE Mountain!)
  {
    id: 'trail_tussock_switchback',
    name: 'Tussock Pass Switchbacks',
    surface: 'loose_dirt',
    halfWidth: 3.1,
    isMainRoad: false,
    points: [
      // Start at lower valley base & sweep diagonally across south flank -> hairpin -> east -> hairpin -> north -> summit!
      [42, -395],
      [185, -370],
      [340, -355], // Switchback 1 outer bench (low elevation, climbing gently sideways)
      [475, -390],
      [525, -455], // Hairpin bend 1
      [430, -495],
      [285, -490], // Sweep west horizontally along mid-mountain shelf
      [195, -545], // Hairpin bend 2
      [290, -595],
      [435, -605], // Upper contour bench
      [530, -645], // Hairpin bend 3
      [455, -695],
      [360, -685], // High alpine lookout shelf
    ],
  },
  // 9. Snowline Research Spur (upper scree track branching off Tussock Pass)
  {
    id: 'trail_snowline_spur',
    name: 'Snowline Ridge Track',
    surface: 'scree',
    halfWidth: 3.0,
    isMainRoad: false,
    points: [
      [435, -605],
      [560, -585],
      [685, -610],
      [740, -675],
    ],
  },

  // === WEST BACKCOUNTRY TRACKS ===
  // 10. Riverbend Crossing & West Station Track
  {
    id: 'trail_riverbend',
    name: 'Riverbend Track',
    surface: 'gravel',
    halfWidth: 3.4,
    isMainRoad: false,
    points: [
      [-200, 34],
      [-240, -55],
      [-295, -148], // Shallow river ford (marked with guide poles!)
      [-375, -210],
      [-495, -195],
      [-615, -145],
    ],
  },
  // 11. Misty Brook Forest Loop (SW dense woods)
  {
    id: 'trail_misty_hollow',
    name: 'Misty Hollow Track',
    surface: 'loose_dirt',
    halfWidth: 3.2,
    isMainRoad: false,
    points: [
      [-200, 34],
      [-245, 165],
      [-320, 290],
      [-445, 345],
      [-565, 290],
      [-645, 195],
      [-560, 78],
    ],
  },
  // 12. South-West Timber Ridge Track
  {
    id: 'trail_sw_timber',
    name: 'Totara Ridge Track',
    surface: 'clay',
    halfWidth: 3.1,
    isMainRoad: false,
    points: [
      [-320, 290],
      [-385, 425],
      [-475, 555],
      [-585, 625],
    ],
  },
  // 13. Beechwood Ridge Cross-Country Link (connects South Valley to Misty Brook)
  {
    id: 'trail_beech_link',
    name: 'Beech Ridge Track',
    surface: 'loose_dirt',
    halfWidth: 3.1,
    isMainRoad: false,
    points: [
      [48, 390],
      [-85, 420],
      [-210, 480],
      [-310, 560],
      [-415, 595],
    ],
  },
  // 14. MT. KAURI HORIZONTAL SWITCHBACK TRAIL (wraps gently along eastern & southern flanks of NW mountain!)
  {
    id: 'trail_kauri_switchback',
    name: 'Mt. Kauri Switchbacks',
    surface: 'loose_dirt',
    halfWidth: 3.1,
    isMainRoad: false,
    points: [
      // Enters smoothly from north gravel & wraps horizontally across Mt. Kauri!
      [24, -270],
      [-115, -310],
      [-270, -355],
      [-415, -365], // Lower contour shelf
      [-555, -395],
      [-625, -455], // Hairpin 1
      [-545, -505],
      [-395, -505], // Mid-mountain horizontal traverse
      [-285, -565], // Hairpin 2
      [-370, -615],
      [-520, -625], // Upper contour traverse
      [-625, -670], // Hairpin 3
      [-550, -720],
      [-440, -715], // High hut bench
    ],
  },
  // 15. South Pass Clay Spur (short slick clay climb off Beechwood Valley Road)
  {
    id: 'trail_south_pass',
    name: 'South Pass Track',
    surface: 'clay',
    halfWidth: 3.0,
    isMainRoad: false,
    points: [
      [72, 650],
      [195, 675],
      [330, 645],
      [445, 595],
      [560, 610],
    ],
  },
];

// === SHORT, DRIVABLE MUD & PEAT BOG SECTIONS (never whole roads!) ===
export const MUD_HOLLOWS: TerrainZoneDef[] = [
  { x: 430, z: 285, rx: 16, rz: 13 },   // Short mud dip on Sawmill track
  { x: 525, z: 25, rx: 15, rz: 12 },    // Short wet hollow on Fern Creek track
  { x: -320, z: 290, rx: 16, rz: 13 },  // Misty Hollow damp corner
  { x: 285, z: 130, rx: 14, rz: 11 },   // Pine Hollow seep
  { x: -210, z: 480, rx: 15, rz: 12 },  // Beech Ridge wet pocket
  { x: 195, z: 675, rx: 16, rz: 12 },   // South Pass mud trough
];

// Only 3 compact peat bog pockets (tucked slightly off center so players can pick their line!)
export const PEAT_BOGS: TerrainZoneDef[] = [
  { x: 542, z: 372, rx: 12, rz: 10 },   // Sawmill side-bog
  { x: -458, z: 352, rx: 12, rz: 10 },  // Misty Hollow bog edge
  { x: 338, z: 652, rx: 11, rz: 9 },    // South Pass bog edge
];

export const CLAY_ZONES: TerrainZoneDef[] = [
  { x: -455, z: 520, rx: 30, rz: 22 },
  { x: 270, z: 660, rx: 28, rz: 20 },
  { x: 480, z: 220, rx: 24, rz: 18 },
];

export const SAND_BANKS: TerrainZoneDef[] = [
  { x: 405, z: -115, rx: 28, rz: 16 },
  { x: 255, z: -120, rx: 30, rz: 16 },
  { x: -165, z: -135, rx: 28, rz: 16 },
  { x: -425, z: -185, rx: 30, rz: 16 },
];

export const SCREE_ZONES: TerrainZoneDef[] = [
  { x: 645, z: -610, rx: 46, rz: 30 },
  { x: 380, z: -685, rx: 42, rz: 26 },
  { x: -490, z: -690, rx: 44, rz: 28 },
];

// Helper: place a building safely offset OFF the road beside its dropoff driveway!
function makeClient(
  id: string,
  name: string,
  region: string,
  difficulty: ClientLocation['difficulty'],
  dropoffX: number,
  dropoffZ: number,
  offsetX: number,
  offsetZ: number,
  style: ClientLocation['style']
): ClientLocation {
  const position = new THREE.Vector3(dropoffX + offsetX, 0, dropoffZ + offsetZ);
  const dropoffPos = new THREE.Vector3(dropoffX, 0, dropoffZ);
  // Face the building cleanly toward the driveway dropoff point!
  const yaw = Math.atan2(dropoffX - position.x, dropoffZ - position.z);
  return { id, name, region, difficulty, position, dropoffPos, yaw, style };
}

// === 16 CAREFULLY PLACED DELIVERY LOCATIONS (ALL offset clear of roads!) ===
export const CLIENT_LOCATIONS: ClientLocation[] = [
  // Roadside & Valley Farms (easy/medium)
  makeClient('east_store', 'Kowhai General Store', 'East State Highway', 'road', 255, 36, 0, -20, 'store'),
  makeClient('west_store', 'Glacier Junction Store', 'West State Highway', 'road', -560, 78, 0, -21, 'store'),
  makeClient('highway_camp', 'Pinecrest Holiday Camp', 'Far East Highway', 'road', 740, 12, 16, -18, 'camp'),
  makeClient('north_barn', 'Highcountry Woolshed', 'North Valley Gravel', 'road', 28, -515, -22, 0, 'barn'),
  makeClient('south_homestead', 'Beechwood Homestead', 'South Valley Road', 'road', 72, 650, -22, 10, 'homestead'),

  // Forest Dirt & Sand Tracks (medium)
  makeClient('pine_cottage', 'Pine Hollow Cottage', 'SE Forest Track', 'dirt', 220, 445, -19, 12, 'cabin'),
  makeClient('fern_homestead', 'Fern Creek Station', 'NE River Valley', 'dirt', 615, -345, 22, -6, 'station'),
  makeClient('riverbend', "Riverbend Shearers' Quarters", 'West Braided River', 'dirt', -615, -145, -16, -18, 'homestead'),
  makeClient('misty_cabin', 'Misty Hollow Bush Hut', 'SW Dense Forest', 'dirt', -645, 195, -20, 8, 'cabin'),
  makeClient('east_camp', 'Braided Flats Camp', 'East River Sandbars', 'dirt', 355, -180, -14, -18, 'camp'),

  // Mud / Clay / Backcountry Logging (hard)
  makeClient('sawmill', 'Old Beechwood Sawmill', 'Deep SE Logging Trail', 'mud', 560, 610, 24, 14, 'sawmill'),
  makeClient('totara_barn', 'Totara Ridge Hay Barn', 'SW Clay Track', 'mud', -585, 625, -22, 14, 'barn'),
  makeClient('south_pass_hut', 'South Pass Musterers Hut', 'Southern Clay Spur', 'mud', 445, 595, -8, -22, 'cabin'),

  // Extreme High-Mountain Switchback Destinations
  makeClient('kauri_hut', 'Mt. Kauri Ridge Hut', 'NW Switchback Summit', 'extreme', -440, -715, 0, -22, 'cabin'),
  makeClient('tussock_lookout', 'Tussock Peak Lookout', 'NE Switchback Summit', 'extreme', 360, -685, -18, -16, 'lookout'),
  makeClient('snowline_station', 'Snowline Weather Station', 'High Alpine Scree', 'extreme', 740, -675, 18, -18, 'station'),
];

// === PRE-BAKED SPLINES FOR FAST, HIGH-PRECISION ROADS, RIVERS & BENCH CUTTING ===
function catmullRomSample(
  points: Array<[number, number]>,
  stepMeters: number
): Array<{ x: number; z: number; tx: number; tz: number; distAlong: number }> {
  const vecs = points.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(vecs, false, 'centripetal', 0.5);
  const length = curve.getLength();
  const count = Math.max(8, Math.ceil(length / stepMeters));
  const out: Array<{ x: number; z: number; tx: number; tz: number; distAlong: number }> = [];

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    out.push({ x: p.x, z: p.z, tx: tan.x, tz: tan.z, distAlong: t * length });
  }
  return out;
}

/** Raw natural mountain & valley elevation (before road bench cuts & stream carving) */
function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function vnoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function terrainFbm(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * (vnoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.04;
    amp *= 0.49;
  }
  return value;
}

export function terrainRidgedFbm(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.55;
  let freq = 1;
  let weight = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1.0 - Math.abs(vnoise(x * freq, z * freq) * 2 - 1);
    n = n * n * weight;
    weight = THREE.MathUtils.clamp(n * 1.5, 0.22, 1.0);
    value += n * amp;
    freq *= 2.06;
    amp *= 0.48;
  }
  return value;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Shared raw landform height (valleys + 3 dramatic NZ mountains + Southern Alps rim) */
export function evaluateNaturalHeight(x: number, z: number): number {
  // Broad rolling NZ forested valley floor
  let h =
    terrainFbm(x * 0.0028 + 2.4, z * 0.0028 - 1.3, 4) * 14.0 +
    terrainFbm(x * 0.0095 - 4.1, z * 0.0095 + 3.2, 3) * 3.8 +
    terrainFbm(x * 0.032 + 1.1, z * 0.032 - 2.7, 2) * 0.75 +
    4.5;

  // Massif 1: Tussock Range (NE Alpine Mountain ~96m, climbed horizontally by switchbacks!)
  const tussockD = Math.hypot((x - 420) / 290, (z - -650) / 245);
  if (tussockD < 1.35) {
    const m = 1 - smoothstep(0.08, 1.25, tussockD);
    const ridge = 0.72 + 0.28 * terrainRidgedFbm(x * 0.006, z * 0.006, 3);
    h += m * m * 88 * ridge;
  }

  // Massif 2: Mt. Kauri (NW Forested Mountain ~82m, climbed by contour switchbacks!)
  const kauriD = Math.hypot((x - -465) / 270, (z - -660) / 235);
  if (kauriD < 1.35) {
    const m = 1 - smoothstep(0.08, 1.25, kauriD);
    const ridge = 0.74 + 0.26 * terrainRidgedFbm(x * 0.0065 + 4.2, z * 0.0065 - 1.8, 3);
    h += m * m * 76 * ridge;
  }

  // Massif 3: Southern Beech Ridge (South forested ridge ~44m)
  const southD = Math.hypot((x - -160) / 360, (z - 620) / 220);
  if (southD < 1.35) {
    const m = 1 - smoothstep(0.12, 1.28, southD);
    h += m * m * 36;
  }

  // Valley floor kept gently navigable along central highway corridor (z ≈ 26)
  const hwyFlat = (1 - smoothstep(45, 165, Math.abs(z - 32))) * (1 - smoothstep(680, 860, Math.abs(x)));
  h = THREE.MathUtils.lerp(h, 4.2 + terrainFbm(x * 0.004, z * 0.004, 2) * 2.5, hwyFlat * 0.65);

  // Towering Southern Alps perimeter wall keeping player naturally inside the 1800m valley
  const radial = Math.max(Math.abs(x), Math.abs(z));
  if (radial > 745) {
    const rim = smoothstep(745, 895, radial);
    const rimPeaks = 0.48 + 0.52 * terrainRidgedFbm(x * 0.006 + 7.1, z * 0.006 - 3.2, 4);
    h += rim * rim * 165 * rimPeaks;
  }

  // Flat HQ plateau around (0, -2)
  const hqDist = Math.hypot(x - HQ_CENTER.x, z - HQ_CENTER.z);
  if (hqDist < 60) {
    const hqFlat = 1 - smoothstep(32, 58, hqDist);
    h = THREE.MathUtils.lerp(h, 3.8, hqFlat);
  }

  return h;
}

let cachedStreams: BakedStream[] | null = null;
let cachedPaths: BakedPath[] | null = null;

/** Pre-bake flowing river & stream splines with monotonically descending water elevations! */
export function getBakedStreams(): BakedStream[] {
  if (cachedStreams) return cachedStreams;

  // Main river base elevation (~1.0m in central lowlands, gently sloping west->east)
  const mainRiverElevation = (x: number): number => 1.5 - ((x + 860) / 1720) * 1.1;

  cachedStreams = STREAM_DEFS.map((def) => {
    const pts = catmullRomSample(def.points, 9.0);
    const samples: BakedStreamSample[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    // Sample natural heights along stream, then enforce monotonic downhill slope!
    const rawWaterYs: number[] = pts.map((p) => {
      if (def.id === 'waimak_river') return mainRiverElevation(p.x);
      // Tributary streams start high up on mountain flanks and drain cleanly into main river
      return evaluateNaturalHeight(p.x, p.z) - 0.55;
    });

    // Smooth downhill enforcement from upstream (0) to downstream (end)
    if (def.id !== 'waimak_river') {
      const endTarget = mainRiverElevation(pts[pts.length - 1].x) + 0.05;
      rawWaterYs[rawWaterYs.length - 1] = endTarget;
      for (let i = rawWaterYs.length - 2; i >= 0; i--) {
        rawWaterYs[i] = Math.max(rawWaterYs[i], rawWaterYs[i + 1] + 0.12);
      }
      // Smooth profile with 3 passes
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 1; i < rawWaterYs.length - 1; i++) {
          rawWaterYs[i] = (rawWaterYs[i - 1] + rawWaterYs[i] * 2 + rawWaterYs[i + 1]) * 0.25;
        }
      }
      // Cap maximum elevation of tributary headwaters so streams hug valleys cleanly
      for (let i = 0; i < rawWaterYs.length; i++) {
        const nat = evaluateNaturalHeight(pts[i].x, pts[i].z) - 0.3;
        rawWaterYs[i] = Math.min(rawWaterYs[i], nat);
      }
      // Ensure monotonic non-increasing
      for (let i = rawWaterYs.length - 2; i >= 0; i--) {
        if (rawWaterYs[i] < rawWaterYs[i + 1] + 0.02) {
          rawWaterYs[i] = rawWaterYs[i + 1] + 0.02;
        }
      }
    }

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const wy = rawWaterYs[i];
      const nx = -p.tz;
      const nz = p.tx;
      minX = Math.min(minX, p.x - def.halfWidth - 20);
      maxX = Math.max(maxX, p.x + def.halfWidth + 20);
      minZ = Math.min(minZ, p.z - def.halfWidth - 20);
      maxZ = Math.max(maxZ, p.z + def.halfWidth + 20);
      samples.push({
        x: p.x,
        z: p.z,
        waterY: wy,
        bedY: wy - def.depth,
        halfWidth: def.halfWidth,
        tx: p.tx,
        tz: p.tz,
        nx,
        nz,
        distAlong: p.distAlong,
      });
    }

    return { def, samples, minX, maxX, minZ, maxZ };
  });

  return cachedStreams;
}

/** Query nearest river/stream at (x, z) — returns distance, bank ratio, waterY & bedY */
export function queryNearestStream(
  x: number,
  z: number
): { dist: number; waterY: number; bedY: number; halfWidth: number; stream: BakedStream } | null {
  const streams = getBakedStreams();
  let bestDist = Infinity;
  let bestWaterY = -999;
  let bestBedY = -999;
  let bestHalfW = 5;
  let bestStream: BakedStream | null = null;

  for (let s = 0; s < streams.length; s++) {
    const st = streams[s];
    if (x < st.minX || x > st.maxX || z < st.minZ || z > st.maxZ) continue;
    const arr = st.samples;
    for (let i = 0; i < arr.length - 1; i++) {
      const a = arr[i];
      const b = arr[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz;
      const t = lenSq > 1e-5 ? THREE.MathUtils.clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1) : 0;
      const cx = a.x + abx * t;
      const cz = a.z + abz * t;
      const d = Math.hypot(x - cx, z - cz);
      if (d < bestDist) {
        bestDist = d;
        bestWaterY = a.waterY + (b.waterY - a.waterY) * t;
        bestBedY = a.bedY + (b.bedY - a.bedY) * t;
        bestHalfW = st.def.halfWidth;
        bestStream = st;
      }
    }
  }

  if (!bestStream) return null;
  return { dist: bestDist, waterY: bestWaterY, bedY: bestBedY, halfWidth: bestHalfW, stream: bestStream };
}

/** Pre-bake smooth road/switchback splines with gentle grade-clamped elevations! */
export function getBakedPaths(): BakedPath[] {
  if (cachedPaths) return cachedPaths;

  cachedPaths = MAP_PATHS.map((def) => {
    const pts = catmullRomSample(def.points, 7.0);
    const heights: number[] = pts.map((p) => {
      let y = evaluateNaturalHeight(p.x, p.z);
      // Keep roads dipping gracefully through river fords (not floating!)
      const st = queryNearestStream(p.x, p.z);
      if (st && st.dist < st.halfWidth * 1.15 && def.id !== 'north_gravel' && def.id !== 'main_highway') {
        y = Math.min(y, st.bedY + 0.12);
      }
      // Keep highway & HQ junction flat at 3.8m
      if (Math.hypot(p.x - HQ_CENTER.x, p.z - HQ_CENTER.z) < 42) y = 3.8;
      // Gently lift mountain bridge over main river
      if (def.id === 'north_gravel' && st && st.stream.def.id === 'waimak_river' && st.dist < st.halfWidth * 1.4) {
        y = Math.max(y, st.waterY + 1.8);
      }
      return y;
    });

    // Smooth longitudinal road profile so mountain switchbacks have silky, realistic grades!
    const passes = def.isMainRoad ? 14 : 10;
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 1; i < heights.length - 1; i++) {
        heights[i] = (heights[i - 1] + heights[i] * 2 + heights[i + 1]) * 0.25;
      }
    }

    // Clamp max longitudinal road grade (~14% on main roads, ~18% on mountain switchbacks!)
    const maxGrade = def.isMainRoad ? 0.12 : 0.175;
    for (let i = 1; i < heights.length; i++) {
      const segLen = Math.max(0.5, pts[i].distAlong - pts[i - 1].distAlong);
      const maxDelta = segLen * maxGrade;
      heights[i] = THREE.MathUtils.clamp(heights[i], heights[i - 1] - maxDelta, heights[i - 1] + maxDelta);
    }
    // Re-smooth gently once after grade clamp
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < heights.length - 1; i++) {
        heights[i] = (heights[i - 1] + heights[i] * 2 + heights[i + 1]) * 0.25;
      }
    }

    const samples: BakedPathSample[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const pad = def.halfWidth + 24;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      minX = Math.min(minX, p.x - pad);
      maxX = Math.max(maxX, p.x + pad);
      minZ = Math.min(minZ, p.z - pad);
      maxZ = Math.max(maxZ, p.z + pad);
      samples.push({
        x: p.x,
        z: p.z,
        y: heights[i],
        tx: p.tx,
        tz: p.tz,
        nx: -p.tz,
        nz: p.tx,
        distAlong: p.distAlong,
      });
    }

    return {
      def,
      samples,
      minX,
      maxX,
      minZ,
      maxZ,
      totalLength: pts[pts.length - 1].distAlong,
    };
  });

  return cachedPaths;
}

export function queryNearestPath(
  x: number,
  z: number
): { dist: number; path: RoadPath; normalizedDist: number; roadY: number } {
  const paths = getBakedPaths();
  let bestDist = Infinity;
  let bestPath = MAP_PATHS[0];
  let bestNorm = Infinity;
  let bestY = 4;

  for (let p = 0; p < paths.length; p++) {
    const bp = paths[p];
    if (x < bp.minX || x > bp.maxX || z < bp.minZ || z > bp.maxZ) continue;
    const arr = bp.samples;
    for (let i = 0; i < arr.length - 1; i++) {
      const a = arr[i];
      const b = arr[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz;
      const t = lenSq > 1e-5 ? THREE.MathUtils.clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1) : 0;
      const d = Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t));
      const norm = d / bp.def.halfWidth;
      if (norm < bestNorm) {
        bestNorm = norm;
        bestDist = d;
        bestPath = bp.def;
        bestY = a.y + (b.y - a.y) * t;
      }
    }
  }

  return { dist: bestDist, path: bestPath, normalizedDist: bestNorm, roadY: bestY };
}

/** Check if a coordinate is close to ANY road/trail (for guaranteed clear building & tree placement) */
export function isClearOfAllRoads(x: number, z: number, marginMeters: number): boolean {
  const paths = getBakedPaths();
  for (let p = 0; p < paths.length; p++) {
    const bp = paths[p];
    if (x < bp.minX || x > bp.maxX || z < bp.minZ || z > bp.maxZ) continue;
    const arr = bp.samples;
    const threshold = bp.def.halfWidth + marginMeters;
    for (let i = 0; i < arr.length - 1; i += 1) {
      const a = arr[i];
      const b = arr[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz;
      const t = lenSq > 1e-5 ? THREE.MathUtils.clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1) : 0;
      if (Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t)) < threshold) {
        return false;
      }
    }
  }
  return true;
}

/** Compatibility helper for legacy calls returning approximate main river Z at X */
export function riverCenterZ(x: number): number {
  const main = getBakedStreams()[0];
  if (!main) return -150;
  let bestZ = -150;
  let bestDx = Infinity;
  for (const s of main.samples) {
    const dx = Math.abs(s.x - x);
    if (dx < bestDx) {
      bestDx = dx;
      bestZ = s.z;
    }
  }
  return bestZ;
}
