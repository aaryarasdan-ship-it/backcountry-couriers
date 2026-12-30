import * as THREE from 'three';
import {
  CLIENT_LOCATIONS,
  HQ_CENTER,
  isClearOfAllRoads,
  queryNearestStream,
  WORLD_HALF,
} from './mapData';
import { TerrainSystem } from './terrain';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface TreeCollider {
  x: number;
  z: number;
  baseY: number;
  radius: number;
  height: number;
}

interface TreeInstanceData {
  x: number;
  y: number;
  z: number;
  rot: number;
  baseScale: number;
  kind: 'pine' | 'beech' | 'kanuka';
  localIdx: number;
  trunkRadius: number;
  canopyTint: THREE.Color;
  fadeAmount: number; // 0 = solid opaque, 1 = ghosted transparent!
  proxySlot: number;  // -1 when rendered in opaque InstancedMesh
}

interface TransparentProxy {
  group: THREE.Group;
  trunkMesh: THREE.Mesh;
  canopyMeshes: THREE.Mesh[];
  trunkMat: THREE.MeshStandardMaterial;
  canopyMat: THREE.MeshStandardMaterial;
  treeIndex: number;
}

const MAX_TRANSPARENT_PROXIES = 28;
const GRID_CELL_SIZE = 14;

export interface ForestRig {
  group: THREE.Group;
  updateOcclusion: (dt: number, vehiclePos: THREE.Vector3, cameraPos: THREE.Vector3) => void;
  queryNearbyTrunks: (x: number, z: number, radius: number) => TreeCollider[];
}

/**
 * Dense, multi-species NZ backcountry forest (~3,200 trees + ~3,000 bushes/ferns/flax/tussocks).
 * - Trees NEVER disappear/shrink when blocking the camera: they smoothly swap into a glassy
 *   semi-transparent overlay so you always see your vehicle AND the tree itself!
 * - ALL tree trunks remain 100% physically solid via a fast spatial hash collider grid.
 */
export function buildDetailedForest(terrain: TerrainSystem): ForestRig {
  const group = new THREE.Group();
  const rand = seededRand(91423);

  const trees: TreeInstanceData[] = [];
  const spatialGrid = new Map<string, TreeCollider[]>();

  const gridKey = (cx: number, cz: number) => `${cx},${cz}`;

  let pineCount = 0;
  let beechCount = 0;
  let kanukaCount = 0;

  // Populate dense natural forest across the entire 1800m × 1800m map
  for (let i = 0; i < 14000 && trees.length < 3200; i++) {
    const x = (rand() * 2 - 1) * (WORLD_HALF - 110);
    const z = (rand() * 2 - 1) * (WORLD_HALF - 110);

    // Keep HQ apron clear
    if (Math.hypot(x - HQ_CENTER.x, z - HQ_CENTER.z) < 34) continue;

    // Keep all 16 client building yards & driveways clear
    let tooClose = false;
    for (let c = 0; c < CLIENT_LOCATIONS.length; c++) {
      const cl = CLIENT_LOCATIONS[c];
      if (
        Math.hypot(x - cl.position.x, z - cl.position.z) < 19 ||
        Math.hypot(x - cl.dropoffPos.x, z - cl.dropoffPos.z) < 11
      ) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    // Keep ALL roads & mountain switchbacks cleanly clear (extra margin for full canopy!)
    if (!isClearOfAllRoads(x, z, 3.6)) continue;

    // Keep rivers & alpine streams clear
    const st = queryNearestStream(x, z);
    if (st && st.dist < st.halfWidth + 3.2) continue;

    const s = terrain.sample(x, z);
    if (s.surface !== 'grass' && s.surface !== 'clay') continue;
    if (s.height > 54 || s.normal.y < 0.72) continue; // Stay below rocky alpine snowline & off sheer cliffs

    const baseScale = 0.85 + rand() * 1.35;
    const roll = rand();
    const kind: 'pine' | 'beech' | 'kanuka' =
      s.height < 18
        ? roll < 0.40
          ? 'pine'
          : roll < 0.76
            ? 'beech'
            : 'kanuka'
        : roll < 0.68
          ? 'pine'
          : 'kanuka';

    const localIdx = kind === 'pine' ? pineCount++ : kind === 'beech' ? beechCount++ : kanukaCount++;
    const tint = new THREE.Color();
    if (kind === 'pine') {
      tint.setHSL(0.31 + (rand() - 0.5) * 0.05, 0.30 + rand() * 0.14, 0.20 + rand() * 0.09);
    } else if (kind === 'beech') {
      tint.setHSL(0.24 + (rand() - 0.5) * 0.06, 0.34 + rand() * 0.14, 0.26 + rand() * 0.10);
    } else {
      tint.setHSL(0.28 + (rand() - 0.5) * 0.05, 0.26 + rand() * 0.10, 0.30 + rand() * 0.09);
    }

    const trunkRadius = (kind === 'kanuka' ? 0.22 : 0.32) * baseScale;
    const treeHeight = (kind === 'pine' ? 9.5 : 7.8) * baseScale;

    trees.push({
      x,
      y: s.height - 0.25,
      z,
      rot: rand() * Math.PI * 2,
      baseScale,
      kind,
      localIdx,
      trunkRadius,
      canopyTint: tint,
      fadeAmount: 0,
      proxySlot: -1,
    });

    // Register solid physical trunk in spatial hash grid
    const cx = Math.floor(x / GRID_CELL_SIZE);
    const cz = Math.floor(z / GRID_CELL_SIZE);
    const key = gridKey(cx, cz);
    let cell = spatialGrid.get(key);
    if (!cell) {
      cell = [];
      spatialGrid.set(key, cell);
    }
    cell.push({ x, z, baseY: s.height, radius: trunkRadius, height: treeHeight });
  }

  // === HIGHER-DETAIL TREE GEOMETRIES ===
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x563f2c,
    roughness: 0.95,
    flatShading: true,
  });

  // 1. Pine Conifer (tapered trunk + 3 full tiered cone whorls!)
  const pineTrunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 3.2, 7);
  pineTrunkGeo.translate(0, 1.6, 0);
  const pineTier1Geo = new THREE.ConeGeometry(2.4, 3.6, 8);
  pineTier1Geo.translate(0, 3.8, 0);
  const pineTier2Geo = new THREE.ConeGeometry(1.9, 3.4, 8);
  pineTier2Geo.translate(0, 5.7, 0);
  const pineTier3Geo = new THREE.ConeGeometry(1.25, 2.9, 7);
  pineTier3Geo.translate(0, 7.5, 0);
  const pineMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.89,
    flatShading: true,
  });

  const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, pineCount);
  const pineT1 = new THREE.InstancedMesh(pineTier1Geo, pineMat, pineCount);
  const pineT2 = new THREE.InstancedMesh(pineTier2Geo, pineMat, pineCount);
  const pineT3 = new THREE.InstancedMesh(pineTier3Geo, pineMat, pineCount);

  // 2. Southern Beech (tapered trunk + 3-lobe organic broadleaf canopy!)
  const beechTrunkGeo = new THREE.CylinderGeometry(0.17, 0.34, 3.4, 7);
  beechTrunkGeo.translate(0, 1.7, 0);
  const beechMainGeo = new THREE.DodecahedronGeometry(2.15, 0);
  beechMainGeo.scale(1.18, 0.86, 1.12);
  beechMainGeo.translate(0, 4.4, 0);
  const beechSideGeo = new THREE.DodecahedronGeometry(1.45, 0);
  beechSideGeo.scale(1.05, 0.82, 1.0);
  beechSideGeo.translate(1.25, 3.8, 0.55);
  const beechMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    flatShading: true,
  });

  const beechTrunks = new THREE.InstancedMesh(beechTrunkGeo, trunkMat, beechCount);
  const beechMain = new THREE.InstancedMesh(beechMainGeo, beechMat, beechCount);
  const beechSide = new THREE.InstancedMesh(beechSideGeo, beechMat, beechCount);

  // 3. Silver Kanuka / NZ Tall Scrub Tree (slender trunk + airy dual crown tufts!)
  const kanukaTrunkGeo = new THREE.CylinderGeometry(0.11, 0.22, 3.8, 6);
  kanukaTrunkGeo.translate(0, 1.9, 0);
  const kanukaCrownGeo = new THREE.DodecahedronGeometry(1.65, 0);
  kanukaCrownGeo.scale(1.25, 0.65, 1.15);
  kanukaCrownGeo.translate(0, 4.3, 0);
  const kanukaTopGeo = new THREE.DodecahedronGeometry(1.15, 0);
  kanukaTopGeo.scale(1.1, 0.62, 1.1);
  kanukaTopGeo.translate(-0.5, 5.1, -0.3);
  const kanukaMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    flatShading: true,
  });

  const kanukaTrunks = new THREE.InstancedMesh(kanukaTrunkGeo, trunkMat, kanukaCount);
  const kanukaCrown = new THREE.InstancedMesh(kanukaCrownGeo, kanukaMat, kanukaCount);
  const kanukaTop = new THREE.InstancedMesh(kanukaTopGeo, kanukaMat, kanukaCount);

  const allMeshes = [
    pineTrunks, pineT1, pineT2, pineT3,
    beechTrunks, beechMain, beechSide,
    kanukaTrunks, kanukaCrown, kanukaTop,
  ];
  for (const m of allMeshes) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = true;
    m.receiveShadow = true;
  }

  const dummy = new THREE.Object3D();
  const darker = new THREE.Color();

  for (let i = 0; i < trees.length; i++) {
    const t = trees[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.rot, 0);
    dummy.scale.setScalar(t.baseScale);
    dummy.updateMatrix();

    if (t.kind === 'pine') {
      pineTrunks.setMatrixAt(t.localIdx, dummy.matrix);
      pineT1.setMatrixAt(t.localIdx, dummy.matrix);
      pineT2.setMatrixAt(t.localIdx, dummy.matrix);
      pineT3.setMatrixAt(t.localIdx, dummy.matrix);
      pineT1.setColorAt(t.localIdx, t.canopyTint);
      darker.copy(t.canopyTint).offsetHSL(0, 0.02, 0.03);
      pineT2.setColorAt(t.localIdx, darker);
      darker.offsetHSL(0, 0.02, 0.04);
      pineT3.setColorAt(t.localIdx, darker);
    } else if (t.kind === 'beech') {
      beechTrunks.setMatrixAt(t.localIdx, dummy.matrix);
      beechMain.setMatrixAt(t.localIdx, dummy.matrix);
      beechSide.setMatrixAt(t.localIdx, dummy.matrix);
      beechMain.setColorAt(t.localIdx, t.canopyTint);
      darker.copy(t.canopyTint).offsetHSL(0.01, 0, -0.04);
      beechSide.setColorAt(t.localIdx, darker);
    } else {
      kanukaTrunks.setMatrixAt(t.localIdx, dummy.matrix);
      kanukaCrown.setMatrixAt(t.localIdx, dummy.matrix);
      kanukaTop.setMatrixAt(t.localIdx, dummy.matrix);
      kanukaCrown.setColorAt(t.localIdx, t.canopyTint);
      darker.copy(t.canopyTint).offsetHSL(0, 0, 0.04);
      kanukaTop.setColorAt(t.localIdx, darker);
    }
  }

  group.add(...allMeshes);

  // === TRANSPARENT OCCLUSION PROXY POOL (TRUE glass-smooth alpha transparency for blocking trees!) ===
  const proxies: TransparentProxy[] = [];
  const createProxy = (kind: 'pine' | 'beech' | 'kanuka'): TransparentProxy => {
    const g = new THREE.Group();
    g.visible = false;
    const tMat = new THREE.MeshStandardMaterial({
      color: 0x563f2c,
      roughness: 0.95,
      flatShading: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const cMat = new THREE.MeshStandardMaterial({
      color: 0x355837,
      roughness: 0.88,
      flatShading: true,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });

    let trunkMesh: THREE.Mesh;
    const canopyMeshes: THREE.Mesh[] = [];
    if (kind === 'pine') {
      trunkMesh = new THREE.Mesh(pineTrunkGeo, tMat);
      canopyMeshes.push(
        new THREE.Mesh(pineTier1Geo, cMat),
        new THREE.Mesh(pineTier2Geo, cMat),
        new THREE.Mesh(pineTier3Geo, cMat)
      );
    } else if (kind === 'beech') {
      trunkMesh = new THREE.Mesh(beechTrunkGeo, tMat);
      canopyMeshes.push(
        new THREE.Mesh(beechMainGeo, cMat),
        new THREE.Mesh(beechSideGeo, cMat)
      );
    } else {
      trunkMesh = new THREE.Mesh(kanukaTrunkGeo, tMat);
      canopyMeshes.push(
        new THREE.Mesh(kanukaCrownGeo, cMat),
        new THREE.Mesh(kanukaTopGeo, cMat)
      );
    }
    g.add(trunkMesh, ...canopyMeshes);
    group.add(g);
    return { group: g, trunkMesh, canopyMeshes, trunkMat: tMat, canopyMat: cMat, treeIndex: -1 };
  };

  // Pre-allocate small pool of pine/beech/kanuka transparent twins (reused dynamically!)
  const proxyPools: Record<'pine' | 'beech' | 'kanuka', TransparentProxy[]> = {
    pine: [],
    beech: [],
    kanuka: [],
  };
  for (let i = 0; i < 12; i++) {
    const p = createProxy('pine');
    proxyPools.pine.push(p);
    proxies.push(p);
  }
  for (let i = 0; i < 9; i++) {
    const p = createProxy('beech');
    proxyPools.beech.push(p);
    proxies.push(p);
  }
  for (let i = 0; i < 7; i++) {
    const p = createProxy('kanuka');
    proxyPools.kanuka.push(p);
    proxies.push(p);
  }

  const setOpaqueScale = (t: TreeInstanceData, scale: number): void => {
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.rot, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    if (t.kind === 'pine') {
      pineTrunks.setMatrixAt(t.localIdx, dummy.matrix);
      pineT1.setMatrixAt(t.localIdx, dummy.matrix);
      pineT2.setMatrixAt(t.localIdx, dummy.matrix);
      pineT3.setMatrixAt(t.localIdx, dummy.matrix);
    } else if (t.kind === 'beech') {
      beechTrunks.setMatrixAt(t.localIdx, dummy.matrix);
      beechMain.setMatrixAt(t.localIdx, dummy.matrix);
      beechSide.setMatrixAt(t.localIdx, dummy.matrix);
    } else {
      kanukaTrunks.setMatrixAt(t.localIdx, dummy.matrix);
      kanukaCrown.setMatrixAt(t.localIdx, dummy.matrix);
      kanukaTop.setMatrixAt(t.localIdx, dummy.matrix);
    }
  };

  // === RICH UNDERSTORY: BUSHES, FERNS, STREAM FLAX & ALPINE TUSSOCKS ===
  buildUnderstoryFoliage(group, terrain, rand);

  const seg = new THREE.Vector3();
  const updateOcclusion = (
    dt: number,
    vehiclePos: THREE.Vector3,
    cameraPos: THREE.Vector3
  ): void => {
    const vx = vehiclePos.x;
    const vy = vehiclePos.y + 1.1;
    const vz = vehiclePos.z;
    const cx = cameraPos.x;
    const cy = cameraPos.y;
    const cz = cameraPos.z;

    seg.set(vx - cx, vy - cy, vz - cz);
    const segLenSq = seg.lengthSq();
    if (segLenSq < 0.01) return;

    const minX = Math.min(cx, vx) - 10;
    const maxX = Math.max(cx, vx) + 10;
    const minZ = Math.min(cz, vz) - 10;
    const maxZ = Math.max(cz, vz) + 10;

    let pineDirty = false;
    let beechDirty = false;
    let kanukaDirty = false;

    const markDirty = (kind: 'pine' | 'beech' | 'kanuka') => {
      if (kind === 'pine') pineDirty = true;
      else if (kind === 'beech') beechDirty = true;
      else kanukaDirty = true;
    };

    const gMinX = Math.floor(minX / GRID_CELL_SIZE);
    const gMaxX = Math.floor(maxX / GRID_CELL_SIZE);
    const gMinZ = Math.floor(minZ / GRID_CELL_SIZE);
    const gMaxZ = Math.floor(maxZ / GRID_CELL_SIZE);

    // Track active blocking trees in fast scan around camera-to-vehicle AABB
    const blockedSet = new Set<number>();
    const fadeSpeed = Math.min(1, dt * 11);

    // Only scan trees inside the camera->car corridor
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i];
      if (t.x < minX || t.x > maxX || t.z < minZ || t.z > maxZ) continue;
      if (gMaxX - gMinX > 40 && gMaxZ - gMinZ > 40) continue;

      const ty = t.y + 4.0 * t.baseScale;
      const px = t.x - cx;
      const py = ty - cy;
      const pz = t.z - cz;
      const proj = (px * seg.x + py * seg.y + pz * seg.z) / segLenSq;
      if (proj > 0.04 && proj < 1.03) {
        const nearX = cx + seg.x * proj;
        const nearY = cy + seg.y * proj;
        const nearZ = cz + seg.z * proj;
        const dx = t.x - nearX;
        const dy = (ty - nearY) * 0.55;
        const dz = t.z - nearZ;
        const cullRadius = 3.2 + proj * 3.8;
        if (dx * dx + dy * dy + dz * dz < cullRadius * cullRadius) {
          blockedSet.add(i);
        }
      }
    }

    // 1. Update currently proxied trees (fade in or back out to solid opaque!)
    for (const proxy of proxies) {
      if (proxy.treeIndex === -1) continue;
      const t = trees[proxy.treeIndex];
      const stillBlocked = blockedSet.has(proxy.treeIndex);
      const targetFade = stillBlocked ? 1.0 : 0.0;
      t.fadeAmount += (targetFade - t.fadeAmount) * fadeSpeed;

      proxy.canopyMat.opacity = THREE.MathUtils.lerp(0.95, 0.22, t.fadeAmount);
      proxy.trunkMat.opacity = THREE.MathUtils.lerp(0.98, 0.42, t.fadeAmount);

      if (!stillBlocked && t.fadeAmount < 0.05) {
        // Restore solid opaque instance and free proxy slot!
        t.fadeAmount = 0;
        setOpaqueScale(t, t.baseScale);
        markDirty(t.kind);
        proxy.group.visible = false;
        proxy.treeIndex = -1;
        t.proxySlot = -1;
      }
    }

    // 2. Claim free transparent proxy slots for any newly blocking trees
    let activeProxies = 0;
    for (const idx of blockedSet) {
      if (activeProxies >= MAX_TRANSPARENT_PROXIES) break;
      const t = trees[idx];
      if (t.proxySlot !== -1) {
        activeProxies++;
        continue;
      }
      const pool = proxyPools[t.kind];
      const freeProxy = pool.find((p) => p.treeIndex === -1);
      if (!freeProxy) continue;

      freeProxy.treeIndex = idx;
      freeProxy.group.position.set(t.x, t.y, t.z);
      freeProxy.group.rotation.set(0, t.rot, 0);
      freeProxy.group.scale.setScalar(t.baseScale);
      freeProxy.canopyMat.color.copy(t.canopyTint);
      freeProxy.canopyMat.opacity = 0.85;
      freeProxy.trunkMat.opacity = 0.92;
      freeProxy.group.visible = true;

      t.fadeAmount = 0.1;
      t.proxySlot = 1;
      setOpaqueScale(t, 0.0001); // Hide opaque twin while transparent twin is shown!
      markDirty(t.kind);
      activeProxies++;
    }

    if (pineDirty) {
      pineTrunks.instanceMatrix.needsUpdate = true;
      pineT1.instanceMatrix.needsUpdate = true;
      pineT2.instanceMatrix.needsUpdate = true;
      pineT3.instanceMatrix.needsUpdate = true;
    }
    if (beechDirty) {
      beechTrunks.instanceMatrix.needsUpdate = true;
      beechMain.instanceMatrix.needsUpdate = true;
      beechSide.instanceMatrix.needsUpdate = true;
    }
    if (kanukaDirty) {
      kanukaTrunks.instanceMatrix.needsUpdate = true;
      kanukaCrown.instanceMatrix.needsUpdate = true;
      kanukaTop.instanceMatrix.needsUpdate = true;
    }
  };

  const queryNearbyTrunks = (x: number, z: number, radius: number): TreeCollider[] => {
    const out: TreeCollider[] = [];
    const minCx = Math.floor((x - radius) / GRID_CELL_SIZE);
    const maxCx = Math.floor((x + radius) / GRID_CELL_SIZE);
    const minCz = Math.floor((z - radius) / GRID_CELL_SIZE);
    const maxCz = Math.floor((z + radius) / GRID_CELL_SIZE);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cell = spatialGrid.get(gridKey(cx, cz));
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const c = cell[i];
          if (Math.hypot(x - c.x, z - c.z) <= radius + c.radius) {
            out.push(c);
          }
        }
      }
    }
    return out;
  };

  return { group, updateOcclusion, queryNearbyTrunks };
}

function buildUnderstoryFoliage(
  parent: THREE.Group,
  terrain: TerrainSystem,
  rand: () => number
): void {
  const bushes: Array<{ x: number; y: number; z: number; s: number; r: number }> = [];
  const ferns: Array<{ x: number; y: number; z: number; s: number; r: number }> = [];
  const flax: Array<{ x: number; y: number; z: number; s: number; r: number }> = [];
  const tussocks: Array<{ x: number; y: number; z: number; s: number; r: number }> = [];

  for (let i = 0; i < 8200; i++) {
    const x = (rand() * 2 - 1) * (WORLD_HALF - 110);
    const z = (rand() * 2 - 1) * (WORLD_HALF - 110);
    if (Math.hypot(x - HQ_CENTER.x, z - HQ_CENTER.z) < 28) continue;
    if (!isClearOfAllRoads(x, z, 1.4)) continue;

    const s = terrain.sample(x, z);
    if (s.waterDepth > 0.05 || s.surface === 'tarmac' || s.surface === 'snow') continue;

    const st = queryNearestStream(x, z);
    if (st && st.dist < st.halfWidth + 5.5 && flax.length < 750) {
      flax.push({ x, y: s.height - 0.05, z, s: 0.75 + rand() * 0.9, r: rand() * Math.PI * 2 });
    } else if (s.surface === 'grass' && s.height > 24 && tussocks.length < 1100) {
      tussocks.push({ x, y: s.height - 0.05, z, s: 0.7 + rand() * 1.1, r: rand() * Math.PI * 2 });
    } else if ((s.surface === 'grass' || s.surface === 'clay') && s.height < 38) {
      if (rand() < 0.45 && bushes.length < 950) {
        bushes.push({ x, y: s.height - 0.08, z, s: 0.65 + rand() * 1.1, r: rand() * Math.PI * 2 });
      } else if (ferns.length < 1100) {
        ferns.push({ x, y: s.height - 0.05, z, s: 0.7 + rand() * 0.9, r: rand() * Math.PI * 2 });
      }
    }
  }

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  // Leafy rounded NZ forest bushes
  if (bushes.length > 0) {
    const geo = new THREE.DodecahedronGeometry(0.72, 0);
    geo.scale(1.25, 0.78, 1.15);
    geo.translate(0, 0.42, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true });
    const mesh = new THREE.InstancedMesh(geo, mat, bushes.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    for (let i = 0; i < bushes.length; i++) {
      const b = bushes[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.r, 0);
      dummy.scale.setScalar(b.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      tint.setHSL(0.28 + (rand() - 0.5) * 0.06, 0.34, 0.24 + rand() * 0.10);
      mesh.setColorAt(i, tint);
    }
    parent.add(mesh);
  }

  // Forest ferns
  if (ferns.length > 0) {
    const geo = new THREE.ConeGeometry(0.72, 0.58, 6);
    geo.scale(1.0, 0.52, 1.0);
    geo.rotateX(Math.PI);
    geo.translate(0, 0.28, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
    const mesh = new THREE.InstancedMesh(geo, mat, ferns.length);
    for (let i = 0; i < ferns.length; i++) {
      const f = ferns[i];
      dummy.position.set(f.x, f.y, f.z);
      dummy.rotation.set(0, f.r, 0);
      dummy.scale.setScalar(f.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      tint.setHSL(0.29 + (rand() - 0.5) * 0.05, 0.38, 0.28 + (rand() - 0.5) * 0.09);
      mesh.setColorAt(i, tint);
    }
    parent.add(mesh);
  }

  // Spiky NZ harakeke flax clumps along river & stream banks
  if (flax.length > 0) {
    const geo = new THREE.ConeGeometry(0.45, 1.65, 5);
    geo.scale(1.1, 1.0, 0.55);
    geo.translate(0, 0.8, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, flatShading: true });
    const mesh = new THREE.InstancedMesh(geo, mat, flax.length);
    mesh.castShadow = true;
    for (let i = 0; i < flax.length; i++) {
      const fl = flax[i];
      dummy.position.set(fl.x, fl.y, fl.z);
      dummy.rotation.set(0, fl.r, 0);
      dummy.scale.setScalar(fl.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      tint.setHSL(0.25 + (rand() - 0.5) * 0.06, 0.30, 0.30 + rand() * 0.08);
      mesh.setColorAt(i, tint);
    }
    parent.add(mesh);
  }

  // Golden tussock clumps across high alpine slopes
  if (tussocks.length > 0) {
    const geo = new THREE.DodecahedronGeometry(0.55, 0);
    geo.scale(1.25, 0.72, 1.25);
    geo.translate(0, 0.26, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, flatShading: true });
    const mesh = new THREE.InstancedMesh(geo, mat, tussocks.length);
    for (let i = 0; i < tussocks.length; i++) {
      const t = tussocks[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.r, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      tint.setHSL(0.12 + (rand() - 0.5) * 0.04, 0.44, 0.48 + (rand() - 0.5) * 0.10);
      mesh.setColorAt(i, tint);
    }
    parent.add(mesh);
  }
}
