import * as THREE from 'three';
import { SurfaceType } from '../types';
import { TerrainSystem } from './terrain';
import {
  BakedPath,
  BakedStream,
  getBakedPaths,
  getBakedStreams,
  PEAT_BOGS,
} from './mapData';
import { getPbrTextures } from '../visual/pbrTextures';
import type { RoadSurfaceSampler } from './roadVisuals';

export interface SphereObstacle {
  position: THREE.Vector3;
  radius: number;
  surface: SurfaceType;
}

export interface FlatPad {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
  edgeRamp: number;
  surface: SurfaceType;
}

export interface BridgeDeck {
  center: THREE.Vector3;
  halfWidth: number;
  halfLength: number;
  yaw: number;
  topY: number;
  surface: SurfaceType;
  rampLength: number;
}

export interface ObstacleContact {
  height: number;
  normal: THREE.Vector3;
  surface: SurfaceType;
  isRigidSurface?: boolean;
}

interface CrossingInfo {
  x: number;
  z: number;
  roadYaw: number;
  waterY: number;
  streamHalfW: number;
  streamTx: number;
  streamTz: number;
}

function findCrossing(path: BakedPath | undefined, stream: BakedStream | undefined): CrossingInfo | null {
  if (!path || !stream) return null;
  let bestDist = Infinity;
  let best: CrossingInfo | null = null;

  for (let i = 0; i < path.samples.length; i++) {
    const p = path.samples[i];
    if (p.x < stream.minX || p.x > stream.maxX || p.z < stream.minZ || p.z > stream.maxZ) continue;
    for (let j = 0; j < stream.samples.length; j++) {
      const s = stream.samples[j];
      const d = Math.hypot(p.x - s.x, p.z - s.z);
      if (d < bestDist) {
        bestDist = d;
        best = {
          x: (p.x + s.x) * 0.5,
          z: (p.z + s.z) * 0.5,
          roadYaw: Math.atan2(p.tx, p.tz),
          waterY: s.waterY,
          streamHalfW: s.halfWidth,
          streamTx: s.tx,
          streamTz: s.tz,
        };
      }
    }
  }

  return best && bestDist < 16 ? best : null;
}

export class ObstacleSystem {
  public readonly group = new THREE.Group();
  public readonly rocks: SphereObstacle[] = [];
  public readonly bridges: BridgeDeck[] = [];
  public readonly flatPads: FlatPad[] = [];
  private roadSurfaceSampler: RoadSurfaceSampler | null = null;

  public setRoadSurfaceSampler(sampler: RoadSurfaceSampler): void {
    this.roadSurfaceSampler = sampler;
  }

  public registerFlatPad(pad: FlatPad): void {
    this.flatPads.push(pad);
  }

  constructor(terrain: TerrainSystem) {
    const paths = getBakedPaths();
    const streams = getBakedStreams();
    const byPathId = new Map(paths.map((p) => [p.def.id, p]));
    const byStreamId = new Map(streams.map((s) => [s.def.id, s]));

    // 1. Main timber bridge carrying North Valley Road over Waimakariri Gorge River
    const northBridge = findCrossing(byPathId.get('north_gravel'), byStreamId.get('waimak_river'));
    if (northBridge) {
      this.buildTimberBridge(
        terrain,
        northBridge.x,
        northBridge.z,
        northBridge.roadYaw,
        northBridge.waterY + 1.82,
        3.9,
        Math.max(12.5, northBridge.streamHalfW + 3.2),
        5.8,
        'gravel'
      );
    }

    // 2. Concrete/timber highway culvert bridge carrying State Highway 73 over Misty Pine Brook
    const hwyBridge = findCrossing(byPathId.get('main_highway'), byStreamId.get('misty_brook'));
    if (hwyBridge) {
      const groundH = terrain.sample(hwyBridge.x, hwyBridge.z).height;
      const deckY = Math.max(hwyBridge.waterY + 1.15, groundH + 0.12);
      this.buildTimberBridge(
        terrain,
        hwyBridge.x,
        hwyBridge.z,
        hwyBridge.roadYaw,
        deckY,
        4.9,
        Math.max(7.2, hwyBridge.streamHalfW + 2.8),
        4.6,
        'tarmac'
      );
    }

    // 3. Orange/white NZ backcountry ford guide poles at shallow crossings
    const riverbendFord = findCrossing(byPathId.get('trail_riverbend'), byStreamId.get('waimak_river'));
    if (riverbendFord) {
      this.buildFordGuidePosts(terrain, riverbendFord, 6.2);
    }
    const flatsFord = findCrossing(byPathId.get('trail_east_flats'), byStreamId.get('fern_creek'));
    if (flatsFord) {
      this.buildFordGuidePosts(terrain, flatsFord, 4.8);
    }

    // 4. Rustic corduroy bog logs beside the 3 compact peat bog pockets
    this.buildCorduroyBogLogs(terrain);

    // 5. Scattered trailside & climbable greywacke boulders along alpine switchbacks & scree spurs
    this.buildTrailBoulders(terrain, byPathId);
  }

  private buildTrailBoulders(
    terrain: TerrainSystem,
    byPathId: Map<string, BakedPath>
  ): void {
    const rockPbr = getPbrTextures().rock;
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x82898e,
      map: rockPbr.map,
      normalMap: rockPbr.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: rockPbr.roughnessMap,
      roughness: 0.92,
      metalness: 0.05,
      flatShading: true,
    });
    const darkRockMat = new THREE.MeshStandardMaterial({
      color: 0x61696f,
      map: rockPbr.map,
      normalMap: rockPbr.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: rockPbr.roughnessMap,
      roughness: 0.94,
      metalness: 0.05,
      flatShading: true,
    });
    const screeRockMat = new THREE.MeshStandardMaterial({
      color: 0x9aa0a4,
      map: rockPbr.map,
      normalMap: rockPbr.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: rockPbr.roughnessMap,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
    });

    const addRock = (
      rx: number,
      rz: number,
      radius: number,
      sinkRatio: number,
      tone: 'dark' | 'mid' | 'scree',
      seedIdx: number
    ) => {
      const t = terrain.sample(rx, rz);
      const centerY = t.height + radius * (1 - sinkRatio) - radius * 0.14;
      const geo = new THREE.DodecahedronGeometry(radius, 1);
      geo.scale(1.14, 0.72, 1.04);
      const mat = tone === 'dark' ? darkRockMat : tone === 'scree' ? screeRockMat : rockMat;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(rx, centerY, rz);
      mesh.rotation.set(seedIdx * 0.7, seedIdx * 1.3, seedIdx * 0.4);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);

      this.rocks.push({
        position: new THREE.Vector3(rx, centerY - radius * 0.12, rz),
        radius: radius * 0.82,
        surface: tone === 'scree' ? 'scree' : 'rock',
      });
    };

    // Place boulders along trail edges / outside shoulders so switchbacks stay drivable yet rugged!
    const rockTrails: Array<{
      id: string;
      stride: number;
      toneA: 'dark' | 'mid' | 'scree';
      toneB: 'dark' | 'mid' | 'scree';
      baseRad: number;
      allowOnEdge: boolean;
    }> = [
      { id: 'trail_tussock_switchback', stride: 9, toneA: 'mid', toneB: 'scree', baseRad: 0.85, allowOnEdge: true },
      { id: 'trail_kauri_switchback', stride: 9, toneA: 'dark', toneB: 'mid', baseRad: 0.86, allowOnEdge: true },
      { id: 'trail_snowline_spur', stride: 5, toneA: 'scree', toneB: 'dark', baseRad: 0.92, allowOnEdge: true },
      { id: 'trail_riverbend', stride: 8, toneA: 'dark', toneB: 'mid', baseRad: 0.76, allowOnEdge: false },
      { id: 'trail_sawmill', stride: 11, toneA: 'dark', toneB: 'mid', baseRad: 0.82, allowOnEdge: false },
    ];

    let idx = 0;
    for (const cfg of rockTrails) {
      const bp = byPathId.get(cfg.id);
      if (!bp) continue;
      for (let s = 4; s < bp.samples.length - 4; s += cfg.stride) {
        const pt = bp.samples[s];
        const side = (idx % 2 === 0 ? 1 : -1);
        const offsetFactor = cfg.allowOnEdge && idx % 3 === 0 ? 0.86 : 1.38;
        const offset = bp.def.halfWidth * offsetFactor + (idx % 4) * 0.35;
        const rx = pt.x + pt.nx * side * offset;
        const rz = pt.z + pt.nz * side * offset;
        const rad = cfg.baseRad + ((idx * 17) % 10) * 0.045;
        const sink = 0.56 + ((idx * 7) % 4) * 0.03;
        addRock(rx, rz, rad, sink, idx % 2 === 0 ? cfg.toneA : cfg.toneB, idx);
        idx++;
      }
    }
  }

  /** Rustic corduroy log mats tucked along the firmer flank of each peat bog pocket */
  private buildCorduroyBogLogs(terrain: TerrainSystem): void {
    const timberPbr = getPbrTextures().timber;
    const logMat = new THREE.MeshStandardMaterial({
      color: 0x7b5c3e,
      map: timberPbr.map,
      normalMap: timberPbr.normalMap,
      roughnessMap: timberPbr.roughnessMap,
      roughness: 0.92,
      flatShading: true,
    });
    const darkLogMat = new THREE.MeshStandardMaterial({
      color: 0x5b422c,
      map: timberPbr.map,
      normalMap: timberPbr.normalMap,
      roughnessMap: timberPbr.roughnessMap,
      roughness: 0.95,
      flatShading: true,
    });

    const configs = [
      { bogIdx: 0, yaw: 0.82, offsetX: -3.2, offsetZ: -2.0 },
      { bogIdx: 1, yaw: 1.42, offsetX: -1.8, offsetZ: 3.1 },
      { bogIdx: 2, yaw: 0.35, offsetX: 0.5, offsetZ: -2.8 },
    ];

    for (const cfg of configs) {
      const bog = PEAT_BOGS[cfg.bogIdx];
      if (!bog) continue;
      const cx = bog.x + cfg.offsetX;
      const cz = bog.z + cfg.offsetZ;
      const baseH = terrain.sample(cx, cz).height + 0.14;
      const halfWidth = 1.75;
      const halfLength = 5.4;

      const matGroup = new THREE.Group();
      matGroup.position.set(cx, baseH, cz);
      matGroup.rotation.y = cfg.yaw;

      const logCount = 16;
      for (let i = 0; i < logCount; i++) {
        const lz = -halfLength + (i / (logCount - 1)) * (halfLength * 2);
        const r = 0.15 + ((i * 7) % 3) * 0.02;
        const log = new THREE.Mesh(
          new THREE.CylinderGeometry(r, r * 1.05, halfWidth * 2, 6),
          i % 2 === 0 ? logMat : darkLogMat
        );
        log.rotation.z = Math.PI / 2;
        log.position.set(i % 2 === 0 ? 0.07 : -0.07, -0.04, lz);
        log.castShadow = true;
        log.receiveShadow = true;
        matGroup.add(log);
      }

      this.group.add(matGroup);
      this.bridges.push({
        center: new THREE.Vector3(cx, baseH + 0.08, cz),
        halfWidth,
        halfLength,
        yaw: cfg.yaw,
        topY: baseH + 0.08,
        surface: 'gravel',
        rampLength: 0,
      });
    }
  }

  /** Orange/white NZ backcountry marker poles framing shallow river fords */
  private buildFordGuidePosts(
    terrain: TerrainSystem,
    crossing: CrossingInfo,
    halfCorridor: number
  ): void {
    const postMat = new THREE.MeshStandardMaterial({
      color: 0xe6e0d2,
      roughness: 0.72,
      flatShading: true,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xe86430,
      roughness: 0.45,
      flatShading: true,
    });

    const fwdX = Math.sin(crossing.roadYaw);
    const fwdZ = Math.cos(crossing.roadYaw);
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const span = crossing.streamHalfW + 1.8;
    const steps = [-span, -span * 0.35, span * 0.35, span];

    for (const d of steps) {
      for (const side of [-1, 1]) {
        const px = crossing.x + fwdX * d + rightX * side * halfCorridor;
        const pz = crossing.z + fwdZ * d + rightZ * side * halfCorridor;
        const py = terrain.sample(px, pz).height;

        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.35, 0.18), postMat);
        post.position.set(px, py + 1.05, pz);
        post.castShadow = true;
        this.group.add(post);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.38, 0.21), capMat);
        cap.position.set(px, py + 2.1, pz);
        this.group.add(cap);
      }
    }
  }

  private buildTimberBridge(
    terrain: TerrainSystem,
    bx: number,
    bz: number,
    yaw: number,
    deckY: number,
    halfWidth: number,
    halfLength: number,
    rampLen: number,
    surface: SurfaceType
  ): void {
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(bx, deckY, bz);
    bridgeGroup.rotation.y = yaw;

    const timberPbr = getPbrTextures().timber;
    const timberMat = new THREE.MeshStandardMaterial({
      color: surface === 'tarmac' ? 0x62666b : 0x8e6b48,
      map: timberPbr.map,
      normalMap: timberPbr.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: timberPbr.roughnessMap,
      roughness: 0.9,
      flatShading: true,
    });
    const darkTimberMat = new THREE.MeshStandardMaterial({
      color: 0x5c432d,
      map: timberPbr.map,
      normalMap: timberPbr.normalMap,
      roughnessMap: timberPbr.roughnessMap,
      roughness: 0.92,
      flatShading: true,
    });
    const reflectMat = new THREE.MeshStandardMaterial({
      color: 0xffd066,
      emissive: 0xe68826,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(halfWidth * 2, 0.36, halfLength * 2),
      timberMat
    );
    deck.position.y = -0.18;
    deck.castShadow = true;
    deck.receiveShadow = true;
    bridgeGroup.add(deck);

    // Side curbs, low timber guard rails, pilings & approach reflectors
    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.34, halfLength * 2),
        darkTimberMat
      );
      curb.position.set(side * (halfWidth - 0.14), 0.17, 0);
      curb.castShadow = true;
      bridgeGroup.add(curb);

      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.16, halfLength * 2),
        darkTimberMat
      );
      rail.position.set(side * (halfWidth - 0.18), 0.96, 0);
      rail.castShadow = true;
      bridgeGroup.add(rail);

      for (let z = -halfLength + 1.5; z <= halfLength - 1.5; z += 5.2) {
        const piling = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 3.8, 0.32),
          darkTimberMat
        );
        piling.position.set(side * (halfWidth - 0.32), -1.9, z);
        piling.castShadow = true;
        bridgeGroup.add(piling);

        const railPost = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 1.0, 0.18),
          darkTimberMat
        );
        railPost.position.set(side * (halfWidth - 0.18), 0.52, z);
        railPost.castShadow = true;
        bridgeGroup.add(railPost);
      }

      // End hazard reflector markers
      for (const end of [-1, 1]) {
        const marker = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.65, 0.08), reflectMat);
        marker.position.set(side * (halfWidth - 0.08), 0.85, end * (halfLength + 0.12));
        bridgeGroup.add(marker);
      }
    }

    // Approach ramps meeting exact terrain height on both banks
    for (const end of [-1, 1]) {
      const worldEndX = bx + Math.sin(yaw) * end * (halfLength + rampLen * 0.9);
      const worldEndZ = bz + Math.cos(yaw) * end * (halfLength + rampLen * 0.9);
      const groundY = terrain.sample(worldEndX, worldEndZ).height;
      const drop = deckY - groundY;
      const pitch = Math.atan2(drop, rampLen);
      const actualLen = Math.hypot(rampLen, drop);

      const ramp = new THREE.Mesh(
        new THREE.BoxGeometry(halfWidth * 2, 0.28, actualLen),
        timberMat
      );
      ramp.position.set(0, -drop * 0.5 - 0.14, end * (halfLength + rampLen * 0.45));
      ramp.rotation.x = end * pitch;
      ramp.receiveShadow = true;
      bridgeGroup.add(ramp);
    }

    this.group.add(bridgeGroup);
    this.bridges.push({
      center: new THREE.Vector3(bx, deckY, bz),
      halfWidth,
      halfLength: halfLength + rampLen,
      yaw,
      topY: deckY,
      surface,
      rampLength: rampLen,
    });
  }

  public sampleSurfaceAbove(
    x: number,
    z: number,
    terrainHeight: number
  ): ObstacleContact | null {
    let best: ObstacleContact | null = null;

    // 1. Exact rendered road ribbon triangles (zero phase-through on tarmac, gravel & dirt tracks!)
    if (this.roadSurfaceSampler) {
      const road = this.roadSurfaceSampler(x, z);
      if (road && road.height >= terrainHeight - 0.04) {
        best = {
          height: road.height,
          normal: road.normal,
          surface: road.surface,
          isRigidSurface: true,
        };
      }
    }

    // 2. Flat elevated concrete slabs (HQ apron) with smooth edge ramps
    for (let i = 0; i < this.flatPads.length; i++) {
      const p = this.flatPads[i];
      if (
        x >= p.minX - p.edgeRamp &&
        x <= p.maxX + p.edgeRamp &&
        z >= p.minZ - p.edgeRamp &&
        z <= p.maxZ + p.edgeRamp
      ) {
        const dx = Math.max(0, p.minX - x, x - p.maxX);
        const dz = Math.max(0, p.minZ - z, z - p.maxZ);
        const outDist = Math.hypot(dx, dz);
        if (outDist <= p.edgeRamp) {
          const rampT = p.edgeRamp > 0 ? outDist / p.edgeRamp : 0;
          const topY = THREE.MathUtils.lerp(p.topY, terrainHeight, rampT);
          if (topY > terrainHeight - 0.02 && (!best || topY > best.height)) {
            best = {
              height: topY,
              normal: new THREE.Vector3(0, 1, 0),
              surface: p.surface,
              isRigidSurface: true,
            };
          }
        }
      }
    }

    // 3. Climbable boulders
    for (let i = 0; i < this.rocks.length; i++) {
      const rock = this.rocks[i];
      const dx = x - rock.position.x;
      const dz = z - rock.position.z;
      const horizSq = dx * dx + dz * dz;
      const rSq = rock.radius * rock.radius;
      if (horizSq < rSq) {
        const dy = Math.sqrt(rSq - horizSq);
        const topY = rock.position.y + dy;
        if (topY > terrainHeight && (!best || topY > best.height)) {
          const normal = new THREE.Vector3(dx, dy, dz).normalize();
          best = { height: topY, normal, surface: rock.surface, isRigidSurface: true };
        }
      }
    }

    // 4. Timber/concrete bridges & corduroy bog mats
    for (let i = 0; i < this.bridges.length; i++) {
      const b = this.bridges[i];
      const dx = x - b.center.x;
      const dz = z - b.center.z;
      const cos = Math.cos(-b.yaw);
      const sin = Math.sin(-b.yaw);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;

      if (Math.abs(lx) <= b.halfWidth && Math.abs(lz) <= b.halfLength) {
        const flatHalf = Math.max(0.5, b.halfLength - b.rampLength);
        let topY = b.topY;
        if (b.rampLength > 0 && Math.abs(lz) > flatHalf) {
          const rampT = THREE.MathUtils.clamp(
            (Math.abs(lz) - flatHalf) / b.rampLength,
            0,
            1
          );
          topY = THREE.MathUtils.lerp(b.topY, terrainHeight, rampT);
        }
        if (topY > terrainHeight - 0.08 && (!best || topY > best.height)) {
          best = {
            height: topY,
            normal: new THREE.Vector3(0, 1, 0),
            surface: b.surface,
            isRigidSurface: true,
          };
        }
      }
    }

    return best;
  }
}
