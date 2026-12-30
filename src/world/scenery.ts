import * as THREE from 'three';
import { TerrainSystem } from './terrain';
import { GOLDEN_HOUR_SUN_OFFSET } from '../visual/environment';
import {
  CLIENT_LOCATIONS,
  getBakedPaths,
  PEAT_BOGS,
  WORLD_HALF,
} from './mapData';
import { buildRoadRibbons } from './roadVisuals';
import { buildStreamWaterRibbons } from './waterVisuals';
import { buildClientBuilding, buildHqComplex } from './buildings';
import { buildDetailedForest, TreeCollider } from './foliage';
import { ObstacleSystem } from './obstacles';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface SceneryRig {
  group: THREE.Group;
  sunLight: THREE.DirectionalLight;
  setActiveDropoff: (pos: THREE.Vector3 | null) => void;
  queryNearbyTrunks: (x: number, z: number, radius: number) => TreeCollider[];
  update: (
    timeSec: number,
    dt: number,
    vehiclePos: THREE.Vector3,
    cameraPos: THREE.Vector3
  ) => void;
}

/**
 * Builds the tripled 1800m × 1800m NZ Backcountry environment:
 * - Draped road & horizontal mountain switchback ribbons (`roadVisuals.ts`)
 * - 4 downhill-flowing rivers & alpine streams (`waterVisuals.ts`)
 * - Grand dual-bay HQ & 16 detailed delivery buildings (`buildings.ts`)
 * - ~3,200 multi-species trees + understory ferns/flax/bushes/tussocks with true
 *   transparency occlusion & solid physical trunk collision (`foliage.ts`)
 * - Sunlit golden dust/pollen motes drifting around the vehicle + expanded clouds
 */
export function buildScenery(
  scene: THREE.Scene,
  terrain: TerrainSystem,
  obstacles?: ObstacleSystem
): SceneryRig {
  const group = new THREE.Group();

  // 1. Golden-hour atmospheric haze tuned for 1800m alpine vista clarity
  const horizonFog = new THREE.Color(0xdfb992);
  scene.fog = new THREE.FogExp2(horizonFog.getHex(), 0.00125);

  // 2. Golden-Hour Lighting: Low Warm Amber Sun + Cool Twilight-Blue Sky Bounce
  const hemiLight = new THREE.HemisphereLight(0x88addc, 0x524230, 0.78);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffbc73, 3.15);
  sunLight.position.copy(GOLDEN_HOUR_SUN_OFFSET);
  sunLight.castShadow = true;
  // Crisp high-density shadow map (4096px over 104m = ~2.5cm/texel for razor-sharp contact shadows!)
  sunLight.shadow.mapSize.set(4096, 4096);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 320;
  const shadowExtent = 52;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.00028;
  sunLight.shadow.normalBias = 0.035;
  sunLight.shadow.radius = 1.15;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // 3. Detailed Road & Switchback Ribbon Overlays (also registered for exact physics collision!)
  const roadRibbons = buildRoadRibbons(terrain);
  group.add(roadRibbons.group);
  if (obstacles) {
    obstacles.setRoadSurfaceSampler(roadRibbons.sampleHeightAt);
    const hqBaseY = terrain.sample(0, -8).height;
    obstacles.registerFlatPad({
      minX: -15.5,
      maxX: 20.5,
      minZ: -15.85,
      maxZ: 1.65,
      topY: hqBaseY + 0.12,
      edgeRamp: 0.9,
      surface: 'tarmac',
    });
  }

  // 4. Flowing Rivers & Alpine Stream Ribbons (replaces old flat global lake plane!)
  const streamWater = buildStreamWaterRibbons();
  group.add(streamWater.group);

  // 5. Grand Dual-Bay HQ Complex + Fuel Island + Glowing Parking Rings
  const hqRings = buildHqComplex(group, terrain);

  // 6. All 16 Detailed Backcountry Client Buildings (8 distinct archetypes)
  for (const client of CLIENT_LOCATIONS) {
    buildClientBuilding(group, client);
  }

  // 7. Active Delivery Drop-off Beacon (hidden until an order is accepted)
  const dropoffBeacon = buildDropoffBeacon();
  dropoffBeacon.visible = false;
  group.add(dropoffBeacon);

  // 8. Multi-species Detailed Forest (~3,200 trees + bushes/ferns/flax/tussocks)
  //    with glassy transparency occlusion & spatial-hash trunk colliders!
  const forest = buildDetailedForest(terrain);
  group.add(forest.group);

  // 9. Shallow Tannin Peat Bog Pools + Main Road NZ Edge Marker Posts
  buildPeatBogPools(group, terrain);
  buildRoadMarkerPosts(group, terrain);

  // 10. High-Altitude Stylized Clouds spanning 1800m + Sunlit Drifting Dust/Pollen Motes
  const clouds = buildStylizedClouds();
  group.add(clouds);

  const motes = buildSunlitMotes();
  group.add(motes.points);

  scene.add(group);

  const sunOffset = GOLDEN_HOUR_SUN_OFFSET.clone();
  const shadowWorldSize = shadowExtent * 2;
  const shadowTexelSize = shadowWorldSize / 4096;

  return {
    group,
    sunLight,
    setActiveDropoff: (pos: THREE.Vector3 | null) => {
      if (!pos) {
        dropoffBeacon.visible = false;
      } else {
        dropoffBeacon.position.set(pos.x, pos.y + 0.08, pos.z);
        dropoffBeacon.visible = true;
      }
    },
    queryNearbyTrunks: (x: number, z: number, radius: number) =>
      forest.queryNearbyTrunks(x, z, radius),
    update: (
      timeSec: number,
      dt: number,
      vehiclePos: THREE.Vector3,
      cameraPos: THREE.Vector3
    ) => {
      // Snap shadow camera center to texel grid so shadows stay razor-steady while driving
      const snapX = Math.round(vehiclePos.x / shadowTexelSize) * shadowTexelSize;
      const snapZ = Math.round(vehiclePos.z / shadowTexelSize) * shadowTexelSize;
      sunLight.target.position.set(snapX, vehiclePos.y, snapZ);
      sunLight.position.set(
        snapX + sunOffset.x,
        vehiclePos.y + sunOffset.y,
        snapZ + sunOffset.z
      );
      sunLight.target.updateMatrixWorld();

      clouds.position.x = Math.sin(timeSec * 0.008) * 58;
      streamWater.update(timeSec);

      // Subtle pulse on HQ pads & active delivery beacon
      const pulse = 0.88 + 0.12 * Math.sin(timeSec * 3.1);
      for (const ring of hqRings) {
        ring.scale.set(pulse, 1, pulse);
      }
      if (dropoffBeacon.visible) {
        dropoffBeacon.rotation.y = timeSec * 1.1;
        const bp = 0.92 + 0.12 * Math.sin(timeSec * 4.5);
        dropoffBeacon.scale.set(bp, 1, bp);
      }

      // Smoothly make camera-blocking trees transparent (never disappear/shrink!)
      forest.updateOcclusion(dt, vehiclePos, cameraPos);

      // Drift ambient sunlit dust/pollen motes gently around the vehicle
      motes.update(dt, timeSec, vehiclePos);
    },
  };
}

function createGroundRing(radius: number, colorHex: number): THREE.Mesh {
  const geo = new THREE.RingGeometry(radius - 0.36, radius, 32);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geo, mat);
}

function buildDropoffBeacon(): THREE.Group {
  const g = new THREE.Group();

  const ring = createGroundRing(4.5, 0x58e69a);
  g.add(ring);

  const innerRing = createGroundRing(2.3, 0xffe066);
  innerRing.position.y = 0.04;
  g.add(innerRing);

  // Tall translucent vertical beacon visible over distant mountain ridges
  const beamGeo = new THREE.CylinderGeometry(0.65, 1.55, 62, 12, 1, true);
  beamGeo.translate(0, 31, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x58e69a,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  g.add(beam);

  return g;
}

/** Dark reflective standing tannin water pools tucked inside the 3 compact peat bogs */
function buildPeatBogPools(parent: THREE.Group, terrain: TerrainSystem): void {
  const bogMat = new THREE.MeshPhysicalMaterial({
    color: 0x261c15,
    roughness: 0.14,
    metalness: 0.1,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  for (const bog of PEAT_BOGS) {
    const poolGeo = new THREE.CircleGeometry(1, 20);
    poolGeo.rotateX(-Math.PI / 2);
    poolGeo.scale(bog.rx * 0.62, 1, bog.rz * 0.62);
    const h = terrain.sample(bog.x, bog.z).height;
    const pool = new THREE.Mesh(poolGeo, bogMat);
    pool.position.set(bog.x, h + 0.07, bog.z);
    pool.receiveShadow = true;
    parent.add(pool);
  }
}

/** NZ white-and-red reflector roadside marker posts along main sealed & gravel roads */
function buildRoadMarkerPosts(parent: THREE.Group, terrain: TerrainSystem): void {
  const posts: Array<{ x: number; y: number; z: number; yaw: number }> = [];

  for (const bp of getBakedPaths()) {
    if (!bp.def.isMainRoad) continue;
    const arr = bp.samples;
    for (let i = 3; i < arr.length - 3; i += 6) {
      const p = arr[i];
      // Skip right in front of HQ apron
      if (Math.hypot(p.x, p.z - 2) < 32) continue;
      for (const side of [-1, 1]) {
        const px = p.x + p.nx * side * (bp.def.halfWidth + 0.9);
        const pz = p.z + p.nz * side * (bp.def.halfWidth + 0.9);
        const py = terrain.sample(px, pz).height;
        posts.push({ x: px, y: py, z: pz, yaw: Math.atan2(p.tx, p.tz) });
      }
    }
  }

  if (posts.length === 0) return;

  const postGeo = new THREE.BoxGeometry(0.11, 0.95, 0.05);
  postGeo.translate(0, 0.47, 0);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xebe6dc, roughness: 0.6 });
  const refGeo = new THREE.BoxGeometry(0.12, 0.22, 0.06);
  refGeo.translate(0, 0.80, 0);
  const refMat = new THREE.MeshStandardMaterial({
    color: 0xe64a32,
    emissive: 0x6e1a0f,
    emissiveIntensity: 0.4,
    roughness: 0.35,
  });

  const postInst = new THREE.InstancedMesh(postGeo, postMat, posts.length);
  const refInst = new THREE.InstancedMesh(refGeo, refMat, posts.length);
  postInst.castShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < posts.length; i++) {
    const p = posts[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    postInst.setMatrixAt(i, dummy.matrix);
    refInst.setMatrixAt(i, dummy.matrix);
  }
  parent.add(postInst, refInst);
}

/** Stylized high-altitude clouds scaled cleanly across the 1800m Southern Alps valley */
function buildStylizedClouds(): THREE.Group {
  const clouds = new THREE.Group();
  const rand = seededRand(44821);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xfff0db,
    emissive: 0xdf9f6c,
    emissiveIntensity: 0.16,
    roughness: 0.95,
    flatShading: true,
    transparent: true,
    opacity: 0.88,
  });

  for (let c = 0; c < 34; c++) {
    const cluster = new THREE.Group();
    const puffs = 3 + Math.floor(rand() * 3);
    for (let p = 0; p < puffs; p++) {
      const r = 14 + rand() * 16;
      const geo = new THREE.IcosahedronGeometry(r, 0);
      geo.scale(1.55 + rand() * 0.5, 0.48 + rand() * 0.22, 1.15);
      const puff = new THREE.Mesh(geo, cloudMat);
      puff.position.set(
        (p - puffs * 0.5) * 18 + (rand() - 0.5) * 8,
        (rand() - 0.5) * 5,
        (rand() - 0.5) * 14
      );
      cluster.add(puff);
    }
    cluster.position.set(
      (rand() * 2 - 1) * (WORLD_HALF * 1.15),
      155 + rand() * 68,
      (rand() * 2 - 1) * (WORLD_HALF * 1.15)
    );
    clouds.add(cluster);
  }

  return clouds;
}

/** Soft drifting golden-hour pollen/dust motes floating around the vehicle */
function buildSunlitMotes(): {
  points: THREE.Points;
  update: (dt: number, timeSec: number, vehiclePos: THREE.Vector3) => void;
} {
  const count = 140;
  const span = 52;
  const positions = new Float32Array(count * 3);
  const offsets = new Float32Array(count * 3);
  const rand = seededRand(7123);

  for (let i = 0; i < count; i++) {
    offsets[i * 3] = (rand() - 0.5) * span;
    offsets[i * 3 + 1] = rand() * 9.5 + 0.6;
    offsets[i * 3 + 2] = (rand() - 0.5) * span;
    positions[i * 3] = offsets[i * 3];
    positions[i * 3 + 1] = offsets[i * 3 + 1];
    positions[i * 3 + 2] = offsets[i * 3 + 2];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    color: 0xffe4aa,
    size: 0.24,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;

  const update = (dt: number, timeSec: number, vehiclePos: THREE.Vector3): void => {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const half = span * 0.5;
    for (let i = 0; i < count; i++) {
      offsets[i * 3] += dt * (0.45 + Math.sin(timeSec * 0.4 + i) * 0.22);
      offsets[i * 3 + 2] += dt * (0.28 + Math.cos(timeSec * 0.3 + i * 0.7) * 0.18);

      // Wrap motes smoothly relative to vehicle position
      let rx = ((offsets[i * 3] - vehiclePos.x + half) % span + span) % span - half;
      let rz = ((offsets[i * 3 + 2] - vehiclePos.z + half) % span + span) % span - half;
      const wy = vehiclePos.y + offsets[i * 3 + 1] + Math.sin(timeSec * 0.9 + i) * 0.4;

      pos.setXYZ(i, vehiclePos.x + rx, wy, vehiclePos.z + rz);
    }
    pos.needsUpdate = true;
  };

  return { points, update };
}
