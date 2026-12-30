import * as THREE from 'three';
import { SurfaceType } from '../types';
import { getBakedPaths, HQ_CENTER, MUD_HOLLOWS, queryNearestStream, smoothstep } from './mapData';
import { TerrainSystem } from './terrain';

export interface RoadSurfaceHit {
  height: number;
  normal: THREE.Vector3;
  surface: SurfaceType;
}

export type RoadSurfaceSampler = (x: number, z: number) => RoadSurfaceHit | null;

export interface RoadVisualRig {
  group: THREE.Group;
  sampleHeightAt: RoadSurfaceSampler;
}

interface RoadTri {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  nx: number;
  ny: number;
  nz: number;
  surface: SurfaceType;
}

const ROAD_GRID_CELL = 16;

function createRoadTexture(surface: SurfaceType): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const w = 256;
  const h = 256;
  const mapC = document.createElement('canvas');
  mapC.width = w;
  mapC.height = h;
  const mctx = mapC.getContext('2d')!;

  const roughC = document.createElement('canvas');
  roughC.width = w;
  roughC.height = h;
  const rctx = roughC.getContext('2d')!;

  if (surface === 'tarmac') {
    mctx.fillStyle = '#3f4348';
    mctx.fillRect(0, 0, w, h);
    rctx.fillStyle = '#9c9c9c';
    rctx.fillRect(0, 0, w, h);

    // Subtle aggregate grain + worn dual tire lanes
    for (let i = 0; i < 1600; i++) {
      const px = Math.random() * w;
      const py = Math.random() * h;
      const g = 55 + Math.floor(Math.random() * 28);
      mctx.fillStyle = `rgb(${g},${g},${g + 3})`;
      mctx.fillRect(px, py, 2, 2);
    }
    mctx.fillStyle = 'rgba(30,32,35,0.28)';
    mctx.fillRect(58, 0, 44, h);
    mctx.fillRect(154, 0, 44, h);

    // Crisp NZ rural highway edge lines + dashed yellow centerline
    mctx.fillStyle = '#ecebe4';
    mctx.fillRect(14, 0, 6, h);
    mctx.fillRect(w - 20, 0, 6, h);
    mctx.fillStyle = '#e8b83a';
    mctx.fillRect(w / 2 - 4, 24, 8, 96);
    mctx.fillRect(w / 2 - 4, 152, 8, 96);
  } else if (surface === 'gravel') {
    mctx.fillStyle = '#a89a84';
    mctx.fillRect(0, 0, w, h);
    rctx.fillStyle = '#dcdcdc';
    rctx.fillRect(0, 0, w, h);

    // Compacted wheel tracks & loose center/edge gravel
    mctx.fillStyle = 'rgba(130,118,98,0.42)';
    mctx.fillRect(46, 0, 52, h);
    mctx.fillRect(158, 0, 52, h);
    for (let i = 0; i < 2400; i++) {
      const px = Math.random() * w;
      const py = Math.random() * h;
      const shade = 135 + Math.floor(Math.random() * 65);
      mctx.fillStyle = `rgb(${shade},${shade - 10},${shade - 24})`;
      mctx.fillRect(px, py, 2, 2);
    }
    // Feathered darker verges
    const lg = mctx.createLinearGradient(0, 0, 26, 0);
    lg.addColorStop(0, 'rgba(80,78,56,0.65)');
    lg.addColorStop(1, 'rgba(80,78,56,0)');
    mctx.fillStyle = lg;
    mctx.fillRect(0, 0, 26, h);
    const rg = mctx.createLinearGradient(w - 26, 0, w, 0);
    rg.addColorStop(0, 'rgba(80,78,56,0)');
    rg.addColorStop(1, 'rgba(80,78,56,0.65)');
    mctx.fillStyle = rg;
    mctx.fillRect(w - 26, 0, 26, h);
  } else {
    // Offroad twin-track trails (loose_dirt, clay, sand, scree)
    const palette: Record<string, [string, string, string]> = {
      clay: ['#99603a', '#734224', '#697240'],
      sand: ['#c6b085', '#a18c64', '#86835a'],
      scree: ['#888c90', '#696d71', '#777c6e'],
      loose_dirt: ['#8b6b49', '#63492e', '#58683b'],
    };
    const [baseCol, rutCol, vergeCol] = palette[surface] ?? palette.loose_dirt;

    mctx.fillStyle = baseCol;
    mctx.fillRect(0, 0, w, h);
    rctx.fillStyle = surface === 'clay' ? '#6d6d6d' : '#e6e6e6';
    rctx.fillRect(0, 0, w, h);

    // Grassy/mossy center strip & worn twin wheel ruts!
    const center = mctx.createLinearGradient(102, 0, 154, 0);
    center.addColorStop(0, 'rgba(0,0,0,0)');
    center.addColorStop(0.5, vergeCol);
    center.addColorStop(1, 'rgba(0,0,0,0)');
    mctx.fillStyle = center;
    mctx.fillRect(102, 0, 52, h);

    mctx.fillStyle = rutCol;
    mctx.globalAlpha = 0.65;
    mctx.fillRect(42, 0, 48, h);
    mctx.fillRect(166, 0, 48, h);
    mctx.globalAlpha = 1;

    // Tactile pebble/dirt speckling
    for (let i = 0; i < 2200; i++) {
      const px = Math.random() * w;
      const py = Math.random() * h;
      const dark = Math.random() > 0.5;
      mctx.fillStyle = dark ? 'rgba(30,22,14,0.22)' : 'rgba(235,220,195,0.16)';
      mctx.fillRect(px, py, 2, 3);
    }

    // Soft natural feathered edges so tracks blend seamlessly into forest floor
    const lg = mctx.createLinearGradient(0, 0, 32, 0);
    lg.addColorStop(0, vergeCol);
    lg.addColorStop(1, 'rgba(0,0,0,0)');
    mctx.fillStyle = lg;
    mctx.fillRect(0, 0, 32, h);
    const rg = mctx.createLinearGradient(w - 32, 0, w, 0);
    rg.addColorStop(0, 'rgba(0,0,0,0)');
    rg.addColorStop(1, vergeCol);
    mctx.fillStyle = rg;
    mctx.fillRect(w - 32, 0, 32, h);
  }

  const map = new THREE.CanvasTexture(mapC);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;

  const rough = new THREE.CanvasTexture(roughC);
  rough.wrapS = THREE.ClampToEdgeWrapping;
  rough.wrapT = THREE.RepeatWrapping;
  rough.colorSpace = THREE.NoColorSpace;

  return { map, rough };
}

/**
 * Generates crisp, smooth Catmull-Rom draped ribbon meshes for ALL main roads
 * and offroad mountain switchback tracks AND builds a fast spatial triangle grid
 * so physics tires ride EXACTLY on top of the rendered road surface with zero phasing!
 */
export function buildRoadRibbons(terrain: TerrainSystem): RoadVisualRig {
  const group = new THREE.Group();
  const paths = getBakedPaths();
  const triGrid = new Map<string, RoadTri[]>();
  const key = (gx: number, gz: number) => `${gx},${gz}`;

  const insertTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    surface: SurfaceType
  ) => {
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-5) return;
    nx /= len;
    ny /= len;
    nz /= len;

    const tri: RoadTri = { ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, surface };
    const minGx = Math.floor(Math.min(ax, bx, cx) / ROAD_GRID_CELL);
    const maxGx = Math.floor(Math.max(ax, bx, cx) / ROAD_GRID_CELL);
    const minGz = Math.floor(Math.min(az, bz, cz) / ROAD_GRID_CELL);
    const maxGz = Math.floor(Math.max(az, bz, cz) / ROAD_GRID_CELL);
    for (let gz = minGz; gz <= maxGz; gz++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const k = key(gx, gz);
        let bucket = triGrid.get(k);
        if (!bucket) {
          bucket = [];
          triGrid.set(k, bucket);
        }
        bucket.push(tri);
      }
    }
  };

  const mudSinkMask = (x: number, z: number): number => {
    let m = 0;
    for (let i = 0; i < MUD_HOLLOWS.length; i++) {
      const mh = MUD_HOLLOWS[i];
      const d = Math.hypot((x - mh.x) / mh.rx, (z - mh.z) / mh.rz);
      if (d < 1.0) {
        const v = 1 - smoothstep(0.25, 1.0, d);
        if (v > m) m = v;
      }
    }
    return m;
  };

  const matCache = new Map<SurfaceType, THREE.MeshStandardMaterial>();
  const getMat = (surface: SurfaceType): THREE.MeshStandardMaterial => {
    const existing = matCache.get(surface);
    if (existing) return existing;
    const tex = createRoadTexture(surface);
    const mat = new THREE.MeshStandardMaterial({
      map: tex.map,
      roughnessMap: tex.rough,
      roughness: 0.94,
      metalness: surface === 'tarmac' ? 0.05 : 0.01,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    matCache.set(surface, mat);
    return mat;
  };

  for (const bp of paths) {
    const samples = bp.samples;
    if (samples.length < 2) continue;

    const hw = bp.def.halfWidth + (bp.def.isMainRoad ? 0.55 : 0.35);
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const lx = s.x - s.nx * hw;
      const lz = s.z - s.nz * hw;
      const rx = s.x + s.nx * hw;
      const rz = s.z + s.nz * hw;

      const cSample = terrain.sample(s.x, s.z);
      const lSample = terrain.sample(lx, lz);
      const rSample = terrain.sample(rx, rz);

      const nearStream = queryNearestStream(s.x, s.z);
      const inFord = nearStream && nearStream.dist < nearStream.halfWidth * 0.9;
      const mudDip = bp.def.isMainRoad ? 0 : mudSinkMask(s.x, s.z);

      // Modest hug-the-terrain lift (dips cleanly beneath terrain inside mud hollows so real mud ruts show!)
      const lift =
        mudDip > 0.01
          ? THREE.MathUtils.lerp(0.038, -0.18, mudDip)
          : Math.hypot(s.x - HQ_CENTER.x, s.z - HQ_CENTER.z) < 22
            ? 0.03
            : inFord
              ? 0.015
              : bp.def.isMainRoad
                ? 0.042
                : 0.036;

      const crown = mudDip > 0.1 ? 0 : bp.def.isMainRoad ? 0.025 : 0.012;
      const ly = Math.max(lSample.height, cSample.height - 0.14) + lift;
      const cy = cSample.height + lift + crown;
      const ry = Math.max(rSample.height, cSample.height - 0.14) + lift;

      verts.push(lx, ly, lz);
      verts.push(s.x, cy, s.z);
      verts.push(rx, ry, rz);

      const vCoord = s.distAlong / (bp.def.isMainRoad ? 14 : 10);
      uvs.push(0, vCoord);
      uvs.push(0.5, vCoord);
      uvs.push(1, vCoord);

      if (i < samples.length - 1) {
        const base = i * 3;
        indices.push(base, base + 3, base + 1);
        indices.push(base + 1, base + 3, base + 4);
        indices.push(base + 1, base + 4, base + 2);
        indices.push(base + 2, base + 4, base + 5);
      }
    }

    // Index the exact emitted triangles for physics height queries (skip submerged mud-dip quads!)
    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i] * 3;
      const i1 = indices[i + 1] * 3;
      const i2 = indices[i + 2] * 3;
      const ax = verts[i0], ay = verts[i0 + 1], az = verts[i0 + 2];
      const bx = verts[i1], by = verts[i1 + 1], bz = verts[i1 + 2];
      const cx = verts[i2], cy = verts[i2 + 1], cz = verts[i2 + 2];
      const mx = (ax + bx + cx) / 3;
      const mz = (az + bz + cz) / 3;
      if (!bp.def.isMainRoad && mudSinkMask(mx, mz) > 0.25) continue;
      insertTri(ax, ay, az, bx, by, bz, cx, cy, cz, bp.def.surface);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, getMat(bp.def.surface));
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    group.add(mesh);
  }

  const sampleHeightAt: RoadSurfaceSampler = (x, z) => {
    const bucket = triGrid.get(
      key(Math.floor(x / ROAD_GRID_CELL), Math.floor(z / ROAD_GRID_CELL))
    );
    if (!bucket) return null;

    let bestY = -Infinity;
    let bestTri: RoadTri | null = null;

    for (let i = 0; i < bucket.length; i++) {
      const t = bucket[i];
      // Fast 2D barycentric containment in XZ plane
      const v0x = t.cx - t.ax;
      const v0z = t.cz - t.az;
      const v1x = t.bx - t.ax;
      const v1z = t.bz - t.az;
      const v2x = x - t.ax;
      const v2z = z - t.az;

      const dot00 = v0x * v0x + v0z * v0z;
      const dot01 = v0x * v1x + v0z * v1z;
      const dot02 = v0x * v2x + v0z * v2z;
      const dot11 = v1x * v1x + v1z * v1z;
      const dot12 = v1x * v2x + v1z * v2z;
      const denom = dot00 * dot11 - dot01 * dot01;
      if (Math.abs(denom) < 1e-6) continue;

      const inv = 1 / denom;
      const u = (dot11 * dot02 - dot01 * dot12) * inv;
      const v = (dot00 * dot12 - dot01 * dot02) * inv;
      if (u >= -0.002 && v >= -0.002 && u + v <= 1.002) {
        const y = t.ay + u * (t.cy - t.ay) + v * (t.by - t.ay);
        if (y > bestY) {
          bestY = y;
          bestTri = t;
        }
      }
    }

    if (!bestTri) return null;
    return {
      height: bestY,
      normal: new THREE.Vector3(bestTri.nx, bestTri.ny, bestTri.nz),
      surface: bestTri.surface,
    };
  };

  return { group, sampleHeightAt };
}
