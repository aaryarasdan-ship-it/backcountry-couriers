import * as THREE from 'three';
import { SurfaceType } from '../types';
import { SURFACES } from './surfaces';
import { getPbrTextures } from '../visual/pbrTextures';
import {
  CLAY_ZONES,
  CLIENT_LOCATIONS,
  evaluateNaturalHeight,
  getBakedPaths,
  getBakedStreams,
  HQ_CENTER,
  HQ_SPAWN_POS,
  HQ_ZONES,
  MUD_HOLLOWS,
  PEAT_BOGS,
  SAND_BANKS,
  SCREE_ZONES,
  smoothstep,
  terrainFbm,
  TerrainZoneDef,
  WORLD_HALF,
  WORLD_SIZE,
} from './mapData';

// Legacy sentinel kept only for fallback clamping in vehicle recovery
export const WATER_LEVEL = 0.8;

function zoneMask(x: number, z: number, zones: TerrainZoneDef[], inner = 0.3, outer = 1.0): number {
  let maxMask = 0;
  for (let i = 0; i < zones.length; i++) {
    const zn = zones[i];
    const d = Math.hypot((x - zn.x) / zn.rx, (z - zn.z) / zn.rz);
    if (d < outer) {
      const m = 1 - smoothstep(inner, outer, d);
      if (m > maxMask) maxMask = m;
    }
  }
  return maxMask;
}

export interface TerrainSample {
  height: number;
  baseHeight: number;
  rutDepth: number;
  normal: THREE.Vector3;
  surface: SurfaceType;
  waterDepth: number;
}

export class TerrainSystem {
  public readonly size = WORLD_SIZE;
  public readonly halfSize = WORLD_HALF;
  public readonly segments = 320; // 5.625m base cell across 1800m; crisp draped road & stream ribbons handle fine detail!
  public readonly vertCount = 321;
  public readonly cellSize: number;

  private readonly baseHeights: Float32Array;
  private readonly rutDepths: Float32Array;
  private readonly waterHeights: Float32Array; // -999 where dry, local stream elevation where wet
  private readonly surfaceGrid: Uint8Array;
  private readonly surfaceList: SurfaceType[] = [
    'tarmac',
    'gravel',
    'loose_dirt',
    'grass',
    'mud',
    'peat_bog',
    'clay',
    'sand',
    'scree',
    'snow',
    'water_bed',
    'rock',
  ];

  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colorAttr: THREE.BufferAttribute;
  private readonly roughAttr: THREE.BufferAttribute;
  private readonly baseColors: Float32Array;
  private meshDirty = false;

  constructor() {
    this.cellSize = this.size / this.segments;
    const totalVerts = this.vertCount * this.vertCount;
    this.baseHeights = new Float32Array(totalVerts);
    this.rutDepths = new Float32Array(totalVerts);
    this.waterHeights = new Float32Array(totalVerts);
    this.waterHeights.fill(-999);
    this.surfaceGrid = new Uint8Array(totalVerts);
    this.baseColors = new Float32Array(totalVerts * 3);

    this.geometry = new THREE.PlaneGeometry(
      this.size,
      this.size,
      this.segments,
      this.segments
    );
    this.geometry.rotateX(-Math.PI / 2);

    this.posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(totalVerts * 3);
    this.colorAttr = new THREE.BufferAttribute(colors, 3);
    this.geometry.setAttribute('color', this.colorAttr);

    const roughnesses = new Float32Array(totalVerts);
    this.roughAttr = new THREE.BufferAttribute(roughnesses, 1);
    this.geometry.setAttribute('aSurfRough', this.roughAttr);

    this.generateTerrain();

    const pbr = getPbrTextures().terrain;
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: pbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      flatShading: true,
    });

    // Per-vertex PBR surface roughness so wet mud, peat bogs, clay & riverbanks glint cleanly
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute float aSurfRough;
varying float vSurfRough;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vSurfRough = aSurfRough;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying float vSurfRough;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor * vSurfRough, 0.14, 1.0);`
        );
    };

    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;

    // Snap HQ spawn, bays & all 16 client buildings/dropoffs to exact final heights
    HQ_SPAWN_POS.y = this.sample(HQ_SPAWN_POS.x, HQ_SPAWN_POS.z).height + 0.95;
    HQ_ZONES.garagePad.y = this.sample(HQ_ZONES.garagePad.x, HQ_ZONES.garagePad.z).height;
    HQ_ZONES.depotPad.y = this.sample(HQ_ZONES.depotPad.x, HQ_ZONES.depotPad.z).height;
    HQ_ZONES.fuelPad.y = this.sample(HQ_ZONES.fuelPad.x, HQ_ZONES.fuelPad.z).height;

    for (const c of CLIENT_LOCATIONS) {
      c.position.y = this.sample(c.position.x, c.position.z).height;
      c.dropoffPos.y = this.sample(c.dropoffPos.x, c.dropoffPos.z).height;
    }
  }

  private generateTerrain(): void {
    const streams = getBakedStreams();
    const paths = getBakedPaths();

    // Pre-compute raw natural ground elevation for all vertices
    for (let iz = 0; iz < this.vertCount; iz++) {
      const z = -this.halfSize + iz * this.cellSize;
      for (let ix = 0; ix < this.vertCount; ix++) {
        const x = -this.halfSize + ix * this.cellSize;
        const idx = iz * this.vertCount + ix;
        this.baseHeights[idx] = evaluateNaturalHeight(x, z);
        this.surfaceGrid[idx] = this.surfaceList.indexOf('grass');
      }
    }

    // Pass 1: Carve flowing river & alpine stream channels directly into terrain
    for (let s = 0; s < streams.length; s++) {
      const st = streams[s];
      const hw = st.def.halfWidth;
      const carveOuter = hw * 2.1;
      const minIx = Math.max(0, Math.floor((st.minX + this.halfSize) / this.cellSize));
      const maxIx = Math.min(this.vertCount - 1, Math.ceil((st.maxX + this.halfSize) / this.cellSize));
      const minIz = Math.max(0, Math.floor((st.minZ + this.halfSize) / this.cellSize));
      const maxIz = Math.min(this.vertCount - 1, Math.ceil((st.maxZ + this.halfSize) / this.cellSize));

      const arr = st.samples;
      for (let iz = minIz; iz <= maxIz; iz++) {
        const z = -this.halfSize + iz * this.cellSize;
        for (let ix = minIx; ix <= maxIx; ix++) {
          const x = -this.halfSize + ix * this.cellSize;

          let bestD = Infinity;
          let bestWY = 0;
          let bestBY = 0;
          for (let i = 0; i < arr.length - 1; i++) {
            const a = arr[i];
            const b = arr[i + 1];
            const abx = b.x - a.x;
            const abz = b.z - a.z;
            const lenSq = abx * abx + abz * abz;
            const t = lenSq > 1e-5 ? THREE.MathUtils.clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1) : 0;
            const d = Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t));
            if (d < bestD) {
              bestD = d;
              bestWY = a.waterY + (b.waterY - a.waterY) * t;
              bestBY = a.bedY + (b.bedY - a.bedY) * t;
            }
          }

          if (bestD < carveOuter) {
            const idx = iz * this.vertCount + ix;
            const mask = 1 - smoothstep(hw * 0.45, carveOuter, bestD);
            this.baseHeights[idx] = THREE.MathUtils.lerp(this.baseHeights[idx], bestBY, mask);
            if (bestD < hw * 1.15) {
              if (bestWY > this.waterHeights[idx]) {
                this.waterHeights[idx] = bestWY;
              }
              this.surfaceGrid[idx] = this.surfaceList.indexOf('water_bed');
            } else if (bestD < hw * 1.55) {
              this.surfaceGrid[idx] = this.surfaceList.indexOf('gravel');
            }
          }
        }
      }
    }

    // Pass 2: Bench-cut roads & horizontal mountain switchback shelves cleanly into terrain!
    for (let p = 0; p < paths.length; p++) {
      const bp = paths[p];
      const hw = bp.def.halfWidth;
      const shoulderOuter = hw + (bp.def.isMainRoad ? 11.5 : 8.5);
      const minIx = Math.max(0, Math.floor((bp.minX + this.halfSize) / this.cellSize));
      const maxIx = Math.min(this.vertCount - 1, Math.ceil((bp.maxX + this.halfSize) / this.cellSize));
      const minIz = Math.max(0, Math.floor((bp.minZ + this.halfSize) / this.cellSize));
      const maxIz = Math.min(this.vertCount - 1, Math.ceil((bp.maxZ + this.halfSize) / this.cellSize));
      const arr = bp.samples;
      const surfIdx = this.surfaceList.indexOf(bp.def.surface);

      for (let iz = minIz; iz <= maxIz; iz++) {
        const z = -this.halfSize + iz * this.cellSize;
        for (let ix = minIx; ix <= maxIx; ix++) {
          const x = -this.halfSize + ix * this.cellSize;

          let bestD = Infinity;
          let bestY = 0;
          for (let i = 0; i < arr.length - 1; i++) {
            const a = arr[i];
            const b = arr[i + 1];
            const abx = b.x - a.x;
            const abz = b.z - a.z;
            const lenSq = abx * abx + abz * abz;
            const t = lenSq > 1e-5 ? THREE.MathUtils.clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1) : 0;
            const d = Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t));
            if (d < bestD) {
              bestD = d;
              bestY = a.y + (b.y - a.y) * t;
            }
          }

          if (bestD < shoulderOuter) {
            const idx = iz * this.vertCount + ix;
            const blend = 1 - smoothstep(hw * 0.92, shoulderOuter, bestD);
            // Smooth shelf cut: keeps flat cross-section right on the roadbed (so mountain switchbacks don't flip you!)
            const curH = this.baseHeights[idx];
            // Never fill over the bridged main river gap on north_gravel
            const isBridgeGap =
              bp.def.id === 'north_gravel' && this.waterHeights[idx] > -900;
            if (!isBridgeGap) {
              this.baseHeights[idx] = THREE.MathUtils.lerp(curH, bestY, blend);
            }
            if (bestD < hw * 1.1 && this.waterHeights[idx] < -500) {
              this.surfaceGrid[idx] = surfIdx;
            }
          }
        }
      }
    }

    // Pass 3: Flatten HQ yard & all 16 client building pads cleanly
    for (const c of CLIENT_LOCATIONS) {
      const targetH = this.sampleHeightFast(c.dropoffPos.x, c.dropoffPos.z);
      const minIx = Math.max(0, Math.floor((c.position.x - 24 + this.halfSize) / this.cellSize));
      const maxIx = Math.min(this.vertCount - 1, Math.ceil((c.position.x + 24 + this.halfSize) / this.cellSize));
      const minIz = Math.max(0, Math.floor((c.position.z - 24 + this.halfSize) / this.cellSize));
      const maxIz = Math.min(this.vertCount - 1, Math.ceil((c.position.z + 24 + this.halfSize) / this.cellSize));
      for (let iz = minIz; iz <= maxIz; iz++) {
        const z = -this.halfSize + iz * this.cellSize;
        for (let ix = minIx; ix <= maxIx; ix++) {
          const x = -this.halfSize + ix * this.cellSize;
          const d = Math.hypot(x - c.position.x, z - c.position.z);
          if (d < 22) {
            const idx = iz * this.vertCount + ix;
            const mask = 1 - smoothstep(10, 22, d);
            this.baseHeights[idx] = THREE.MathUtils.lerp(this.baseHeights[idx], targetH, mask);
            if (d < 12 && this.waterHeights[idx] < -500) {
              this.surfaceGrid[idx] = this.surfaceList.indexOf('gravel');
            }
          }
        }
      }
    }

    // Pass 4: Apply localized surface zones (short mud hollows, compact peat bogs, clay, sand, scree, snow) & HQ apron
    for (let iz = 0; iz < this.vertCount; iz++) {
      const z = -this.halfSize + iz * this.cellSize;
      for (let ix = 0; ix < this.vertCount; ix++) {
        const x = -this.halfSize + ix * this.cellSize;
        const idx = iz * this.vertCount + ix;
        const h = this.baseHeights[idx];
        const hqDist = Math.hypot(x - HQ_CENTER.x, z - HQ_CENTER.z);

        let surf = this.surfaceList[this.surfaceGrid[idx]] ?? 'grass';
        let preRut = 0;

        if (hqDist < 25) {
          surf = hqDist < 18 ? 'tarmac' : 'gravel';
          this.baseHeights[idx] = THREE.MathUtils.lerp(h, 3.8, 1 - smoothstep(18, 25, hqDist));
        } else if (this.waterHeights[idx] > -500 && h < this.waterHeights[idx] + 0.25) {
          surf = 'water_bed';
        } else {
          const peatM = zoneMask(x, z, PEAT_BOGS, 0.28, 1.0);
          const mudM = zoneMask(x, z, MUD_HOLLOWS, 0.30, 1.0);
          const clayM = zoneMask(x, z, CLAY_ZONES, 0.28, 1.0);
          const sandM = zoneMask(x, z, SAND_BANKS, 0.28, 1.0);
          const screeM = zoneMask(x, z, SCREE_ZONES, 0.26, 1.0);
          const snowN = terrainFbm(x * 0.015, z * 0.015, 2) * 8.0;

          if (peatM > 0.36) {
            surf = 'peat_bog';
            preRut = peatM * 0.14;
            this.baseHeights[idx] -= peatM * 0.22;
          } else if (mudM > 0.36) {
            surf = 'mud';
            preRut = mudM * 0.09;
            this.baseHeights[idx] -= mudM * 0.16;
          } else if (sandM > 0.36 && surf !== 'tarmac') {
            surf = 'sand';
            preRut = sandM * 0.02;
          } else if (h + snowN > 64 && surf !== 'tarmac') {
            surf = 'snow';
            preRut = 0.03;
          } else if (screeM > 0.35 && surf === 'grass') {
            surf = 'scree';
          } else if (clayM > 0.35 && surf === 'grass') {
            surf = 'clay';
          } else if (h > 50 && surf === 'grass') {
            surf = 'rock';
          }
        }

        this.surfaceGrid[idx] = this.surfaceList.indexOf(surf);
        this.rutDepths[idx] = preRut;
        this.posAttr.setY(idx, this.baseHeights[idx] - preRut);
      }
    }

    // Pass 5: Slope-aware rich vertex colors & PBR surface roughness
    for (let iz = 0; iz < this.vertCount; iz++) {
      const z = -this.halfSize + iz * this.cellSize;
      for (let ix = 0; ix < this.vertCount; ix++) {
        const x = -this.halfSize + ix * this.cellSize;
        const idx = iz * this.vertCount + ix;

        const hL = this.getHeightAtIndex(ix - 1, iz);
        const hR = this.getHeightAtIndex(ix + 1, iz);
        const hD = this.getHeightAtIndex(ix, iz - 1);
        const hU = this.getHeightAtIndex(ix, iz + 1);
        const slope = Math.hypot((hR - hL) / (2 * this.cellSize), (hU - hD) / (2 * this.cellSize));

        const finalH = this.baseHeights[idx] - this.rutDepths[idx];
        const surf = this.surfaceList[this.surfaceGrid[idx]] ?? 'grass';
        const wetNearStream =
          this.waterHeights[idx] > -500 && finalH < this.waterHeights[idx] + 0.55;

        const c = this.computeVertexColor(x, z, finalH, this.rutDepths[idx], surf, slope, wetNearStream);
        this.baseColors[idx * 3] = c.r;
        this.baseColors[idx * 3 + 1] = c.g;
        this.baseColors[idx * 3 + 2] = c.b;
        this.colorAttr.setXYZ(idx, c.r, c.g, c.b);
        this.roughAttr.setX(idx, this.computeSurfaceRoughness(surf, wetNearStream, this.rutDepths[idx]));
      }
    }

    this.posAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.roughAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  private sampleHeightFast(x: number, z: number): number {
    const gx = THREE.MathUtils.clamp((x + this.halfSize) / this.cellSize, 0, this.segments - 0.001);
    const gz = THREE.MathUtils.clamp((z + this.halfSize) / this.cellSize, 0, this.segments - 0.001);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const i00 = iz * this.vertCount + ix;
    return (
      (this.baseHeights[i00] * (1 - fx) + this.baseHeights[i00 + 1] * fx) * (1 - fz) +
      (this.baseHeights[i00 + this.vertCount] * (1 - fx) + this.baseHeights[i00 + this.vertCount + 1] * fx) * fz
    );
  }

  private computeVertexColor(
    x: number,
    z: number,
    h: number,
    rut: number,
    surface: SurfaceType,
    slope: number,
    wetNearStream: boolean
  ): THREE.Color {
    const base = new THREE.Color(SURFACES[surface].colorHex);
    const n = terrainFbm(x * 0.018, z * 0.018, 2);
    const fineN = terrainFbm(x * 0.065, z * 0.065, 1);

    if (surface === 'grass') {
      const forestMoss = new THREE.Color(0x3f5830);
      const tussockGold = new THREE.Color(0xb89c52);
      const highFactor = smoothstep(22, 48, h + n * 8);
      base.lerp(forestMoss, 0.56 * (1 - highFactor));
      base.lerp(tussockGold, highFactor * 0.85);
      // Exposed greywacke cliff/cut-bank rock on steep mountain slopes & switchback cuts!
      if (slope > 0.30) {
        const rockBlend = smoothstep(0.30, 0.62, slope);
        base.lerp(new THREE.Color(0x6d7174), rockBlend * 0.82);
      }
      base.offsetHSL(0, 0, n * 0.05 + fineN * 0.025);
    } else if (surface === 'rock') {
      const snowBlend = smoothstep(66, 92, h + n * 9);
      if (snowBlend > 0.01) {
        base.lerp(new THREE.Color(0xe6edf2), snowBlend * 0.92);
      } else {
        base.offsetHSL(0, 0, n * 0.06 + fineN * 0.03);
      }
    } else if (surface === 'scree') {
      base.lerp(new THREE.Color(0x6b6f73), 0.3 * Math.max(0, fineN));
      base.offsetHSL(0, 0, n * 0.05);
    } else if (surface === 'snow') {
      base.lerp(new THREE.Color(0xbcd0e2), THREE.MathUtils.clamp(-n * 0.32 + rut * 0.85, 0, 0.42));
    } else if (surface === 'peat_bog') {
      base.lerp(new THREE.Color(0x1f1812), THREE.MathUtils.clamp(rut * 1.3, 0, 0.45));
    } else if (surface === 'clay') {
      base.lerp(new THREE.Color(0x7c4a2a), THREE.MathUtils.clamp(0.25 + n * 0.45, 0, 0.5));
    } else if (surface === 'sand') {
      base.offsetHSL(0, 0, fineN * 0.035);
    } else {
      base.offsetHSL(0, 0, n * 0.04 + fineN * 0.02);
    }

    if (wetNearStream && surface !== 'snow') {
      base.multiplyScalar(0.8);
    }

    if (rut > 0.015 && surface !== 'snow') {
      const rutDark = THREE.MathUtils.clamp(rut * 1.6, 0, 0.55);
      base.lerp(new THREE.Color(0x241910), rutDark);
    }
    return base;
  }

  private computeSurfaceRoughness(
    surface: SurfaceType,
    wetNearStream: boolean,
    rut: number
  ): number {
    let r = 0.92;
    switch (surface) {
      case 'peat_bog':
        r = 0.20;
        break;
      case 'mud':
        r = 0.28;
        break;
      case 'clay':
        r = 0.34;
        break;
      case 'water_bed':
        r = 0.18;
        break;
      case 'tarmac':
        r = 0.58;
        break;
      case 'snow':
        r = 0.64;
        break;
      case 'rock':
        r = 0.78;
        break;
      case 'scree':
        r = 0.85;
        break;
      case 'gravel':
        r = 0.88;
        break;
      case 'sand':
        r = 0.94;
        break;
      default:
        r = 0.95;
        break;
    }
    if (wetNearStream && surface !== 'snow') r = Math.min(r, 0.24);
    if (rut > 0.02 && (surface === 'mud' || surface === 'peat_bog' || surface === 'clay' || surface === 'snow')) {
      r = Math.max(0.15, r - rut * 0.45);
    }
    return r;
  }

  private getHeightAtIndex(ix: number, iz: number): number {
    const cx = THREE.MathUtils.clamp(ix, 0, this.vertCount - 1);
    const cz = THREE.MathUtils.clamp(iz, 0, this.vertCount - 1);
    const idx = cz * this.vertCount + cx;
    return this.baseHeights[idx] - this.rutDepths[idx];
  }

  public sample(x: number, z: number): TerrainSample {
    const gx = THREE.MathUtils.clamp(
      (x + this.halfSize) / this.cellSize,
      0,
      this.segments - 0.001
    );
    const gz = THREE.MathUtils.clamp(
      (z + this.halfSize) / this.cellSize,
      0,
      this.segments - 0.001
    );

    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;

    const i00 = iz * this.vertCount + ix;
    const i10 = i00 + 1;
    const i01 = i00 + this.vertCount;
    const i11 = i01 + 1;

    // Exact PlaneGeometry triangle diagonal interpolation:
    // Three.js PlaneGeometry splits each quad along (i01, i10):
    //   tris = [i00, i01, i10] when fx + fz <= 1, and [i01, i11, i10] when fx + fz > 1
    let baseHeight: number;
    let rutDepth: number;
    if (fx + fz <= 1.0) {
      const b00 = this.baseHeights[i00];
      baseHeight =
        b00 + (this.baseHeights[i10] - b00) * fx + (this.baseHeights[i01] - b00) * fz;
      const r00 = this.rutDepths[i00];
      rutDepth =
        r00 + (this.rutDepths[i10] - r00) * fx + (this.rutDepths[i01] - r00) * fz;
    } else {
      const b11 = this.baseHeights[i11];
      baseHeight =
        b11 +
        (this.baseHeights[i01] - b11) * (1 - fx) +
        (this.baseHeights[i10] - b11) * (1 - fz);
      const r11 = this.rutDepths[i11];
      rutDepth =
        r11 +
        (this.rutDepths[i01] - r11) * (1 - fx) +
        (this.rutDepths[i10] - r11) * (1 - fz);
    }

    const height = baseHeight - rutDepth;

    const nix = Math.round(gx);
    const niz = Math.round(gz);
    const nIdx = niz * this.vertCount + nix;
    const surface = this.surfaceList[this.surfaceGrid[nIdx]] ?? 'grass';

    const hL = this.getHeightAtIndex(ix - 1, iz);
    const hR = this.getHeightAtIndex(ix + 1, iz);
    const hD = this.getHeightAtIndex(ix, iz - 1);
    const hU = this.getHeightAtIndex(ix, iz + 1);

    const normal = new THREE.Vector3(hL - hR, 2 * this.cellSize, hD - hU).normalize();
    const localWaterY = this.waterHeights[nIdx];
    const waterDepth = localWaterY > -500 ? Math.max(0, localWaterY - height) : 0;

    return { height, baseHeight, rutDepth, normal, surface, waterDepth };
  }

  public deformAt(x: number, z: number, deltaDepth: number, maxSink: number): void {
    if (deltaDepth <= 0.0001 || maxSink <= 0.001) return;

    const gx = (x + this.halfSize) / this.cellSize;
    const gz = (z + this.halfSize) / this.cellSize;
    const cx = Math.round(gx);
    const cz = Math.round(gz);

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ix = cx + dx;
        const iz = cz + dz;
        if (ix < 1 || ix >= this.vertCount - 1 || iz < 1 || iz >= this.vertCount - 1) {
          continue;
        }
        const dist = Math.hypot(ix - gx, iz - gz);
        if (dist > 1.25) continue;

        const weight = 1 - dist / 1.25;
        const idx = iz * this.vertCount + ix;
        const surf = this.surfaceList[this.surfaceGrid[idx]];
        const surfMax = Math.min(maxSink, SURFACES[surf].maxSink);
        if (surfMax <= 0.001) continue;

        const prevRut = this.rutDepths[idx];
        const nextRut = Math.min(surfMax, prevRut + deltaDepth * weight);
        if (nextRut > prevRut + 0.0002) {
          this.rutDepths[idx] = nextRut;
          this.posAttr.setY(idx, this.baseHeights[idx] - nextRut);

          const br = this.baseColors[idx * 3];
          const bg = this.baseColors[idx * 3 + 1];
          const bb = this.baseColors[idx * 3 + 2];

          if (surf === 'snow') {
            const t = THREE.MathUtils.clamp(nextRut * 2.2, 0, 0.65);
            this.colorAttr.setXYZ(
              idx,
              THREE.MathUtils.lerp(br, 0.52, t),
              THREE.MathUtils.lerp(bg, 0.62, t),
              THREE.MathUtils.lerp(bb, 0.74, t)
            );
          } else if (surf === 'sand') {
            const t = THREE.MathUtils.clamp(nextRut * 2.4, 0, 0.52);
            this.colorAttr.setXYZ(
              idx,
              THREE.MathUtils.lerp(br, 0.48, t),
              THREE.MathUtils.lerp(bg, 0.41, t),
              THREE.MathUtils.lerp(bb, 0.30, t)
            );
          } else if (surf === 'clay') {
            const t = THREE.MathUtils.clamp(nextRut * 2.2, 0, 0.58);
            this.colorAttr.setXYZ(
              idx,
              THREE.MathUtils.lerp(br, 0.36, t),
              THREE.MathUtils.lerp(bg, 0.21, t),
              THREE.MathUtils.lerp(bb, 0.12, t)
            );
          } else {
            const dark = THREE.MathUtils.clamp(nextRut * 1.9, 0, 0.64);
            this.colorAttr.setXYZ(
              idx,
              THREE.MathUtils.lerp(br, 0.12, dark),
              THREE.MathUtils.lerp(bg, 0.085, dark),
              THREE.MathUtils.lerp(bb, 0.055, dark)
            );
          }
          const wet = this.waterHeights[idx] > -500;
          this.roughAttr.setX(idx, this.computeSurfaceRoughness(surf, wet, nextRut));
          this.meshDirty = true;
        }
      }
    }
  }

  public flushDeformations(_dt: number): void {
    if (!this.meshDirty) return;
    this.posAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.roughAttr.needsUpdate = true;
    this.meshDirty = false;
  }
}
