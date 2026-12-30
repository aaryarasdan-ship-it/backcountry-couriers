import * as THREE from 'three';
import { ClientLocation } from '../types';
import { getPbrTextures } from '../visual/pbrTextures';
import { HQ_ZONES } from './mapData';
import { TerrainSystem } from './terrain';

function createSignTexture(text: string, bg: string, fg: string, border?: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = border ?? fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  ctx.fillStyle = fg;
  ctx.font = 'bold 50px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createGroundRing(radius: number, colorHex: number): THREE.Mesh {
  const geo = new THREE.RingGeometry(radius - 0.30, radius, 32);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.80,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geo, mat);
}

function createParkingBayLines(width: number, depth: number, colorHex: number): THREE.Group {
  const bay = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });
  const t = 0.22;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(width, t), mat);
  back.rotation.x = -Math.PI / 2;
  back.position.set(0, 0, -depth * 0.5);
  bay.add(back);

  for (const sx of [-width * 0.5, width * 0.5]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(t, depth), mat);
    side.rotation.x = -Math.PI / 2;
    side.position.set(sx, 0, 0);
    bay.add(side);
  }
  return bay;
}

/** Iconic NZ green corrugated rainwater tank */
function buildWaterTank(tankMat: THREE.Material, pipeMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.85, 14), tankMat);
  cyl.position.y = 0.92;
  cyl.castShadow = true;
  cyl.receiveShadow = true;
  const lid = new THREE.Mesh(new THREE.ConeGeometry(1.12, 0.35, 14), tankMat);
  lid.position.y = 2.02;
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 6), pipeMat);
  pipe.position.set(0.95, 0.95, 0);
  g.add(cyl, lid, pipe);
  return g;
}

/** Classic pitched gable roof with ridge cap & overhanging eaves */
function buildGableRoof(
  widthX: number,
  depthZ: number,
  peakH: number,
  roofMat: THREE.Material,
  trimMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const halfD = depthZ * 0.5;
  const slopeLen = Math.hypot(halfD, peakH);
  const angle = Math.atan2(peakH, halfD);

  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(widthX, 0.16, slopeLen + 0.18), roofMat);
    panel.position.set(0, peakH * 0.5, side * halfD * 0.5);
    panel.rotation.x = side * angle;
    panel.castShadow = true;
    panel.receiveShadow = true;
    g.add(panel);

    // Eave gutter
    const gutter = new THREE.Mesh(new THREE.BoxGeometry(widthX + 0.08, 0.12, 0.14), trimMat);
    gutter.position.set(0, 0.02, side * (halfD + 0.14));
    g.add(gutter);
  }
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(widthX + 0.12, 0.18, 0.28), trimMat);
  ridge.position.y = peakH + 0.06;
  g.add(ridge);
  return g;
}

/** Detailed wooden split-rail fence segment */
function buildFenceRun(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  y: number,
  mat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const len = Math.hypot(x2 - x1, z2 - z1);
  const posts = Math.max(2, Math.round(len / 3.2) + 1);
  const yaw = Math.atan2(x2 - x1, z2 - z1);

  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1);
    const px = THREE.MathUtils.lerp(x1, x2, t);
    const pz = THREE.MathUtils.lerp(z1, z2, t);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.15, 0.14), mat);
    post.position.set(px, y + 0.56, pz);
    post.castShadow = true;
    g.add(post);
  }

  for (const ry of [0.46, 0.90]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.10, len), mat);
    rail.position.set((x1 + x2) * 0.5, y + ry, (z1 + z2) * 0.5);
    rail.rotation.y = yaw;
    rail.castShadow = true;
    g.add(rail);
  }
  return g;
}

/** Detailed Unified Backcountry Couriers HQ (Garage Bay + Dispatch Office + Delivery Depot + Covered Fuel Station) */
export function buildHqComplex(parent: THREE.Group, terrain: TerrainSystem): THREE.Mesh[] {
  const hq = new THREE.Group();
  const baseY = terrain.sample(0, -8).height;
  const pbr = getPbrTextures();

  const creamWall = new THREE.MeshStandardMaterial({
    color: 0xe8e0d0,
    map: pbr.plasterWall.map,
    normalMap: pbr.plasterWall.normalMap,
    roughnessMap: pbr.plasterWall.roughnessMap,
    roughness: 0.9,
    flatShading: true,
  });
  const timberMat = new THREE.MeshStandardMaterial({
    color: 0x8b6745,
    map: pbr.timber.map,
    normalMap: pbr.timber.normalMap,
    roughnessMap: pbr.timber.roughnessMap,
    roughness: 0.88,
    flatShading: true,
  });
  const redRoof = new THREE.MeshStandardMaterial({
    color: 0xb64a38,
    map: pbr.corrugatedIron.map,
    normalMap: pbr.corrugatedIron.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: pbr.corrugatedIron.roughnessMap,
    roughness: 0.52,
    metalness: 0.44,
    flatShading: true,
  });
  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x292f35,
    normalMap: pbr.steel.normalMap,
    roughnessMap: pbr.steel.roughnessMap,
    roughness: 0.48,
    metalness: 0.62,
    flatShading: true,
  });
  const shutterMat = new THREE.MeshStandardMaterial({
    color: 0xc2c8ce,
    map: pbr.corrugatedIron.map,
    normalMap: pbr.corrugatedIron.normalMap,
    roughness: 0.45,
    metalness: 0.55,
  });
  const windowWarm = new THREE.MeshStandardMaterial({
    color: 0xffe49e,
    emissive: 0xffc65c,
    emissiveIntensity: 0.85,
    roughness: 0.18,
  });
  const lampGlow = new THREE.MeshStandardMaterial({
    color: 0xfff5d4,
    emissive: 0xffcf78,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const amberTrim = new THREE.MeshStandardMaterial({ color: 0xe8a432, roughness: 0.48 });
  const greenTrim = new THREE.MeshStandardMaterial({ color: 0x3ea86b, roughness: 0.48 });
  const tankGreen = new THREE.MeshStandardMaterial({
    color: 0x456347,
    map: pbr.corrugatedIron.map,
    normalMap: pbr.corrugatedIron.normalMap,
    roughness: 0.62,
    metalness: 0.28,
  });
  const concreteFloor = new THREE.MeshStandardMaterial({
    color: 0x5d6167,
    roughness: 0.94,
    flatShading: true,
  });

  const building = new THREE.Group();
  building.position.set(0, baseY, -11.5);

  // Main wide concrete apron spanning both drive-in bays & fuel lane
  const slab = new THREE.Mesh(new THREE.BoxGeometry(36.0, 0.16, 17.5), concreteFloor);
  slab.position.set(2.5, 0.04, 4.4);
  slab.receiveShadow = true;
  building.add(slab);

  // Structural rear & outer walls
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(27.0, 4.8, 0.46), creamWall);
  backWall.position.set(0, 2.4, -3.9);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  building.add(backWall);

  for (const sx of [-13.25, 13.25]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.46, 4.8, 8.4), creamWall);
    wall.position.set(sx, 2.4, 0.1);
    wall.castShadow = true;
    wall.receiveShadow = true;
    building.add(wall);
  }

  // Timber-clad central Dispatch & Business Office core
  const officeCore = new THREE.Mesh(new THREE.BoxGeometry(6.0, 4.7, 7.8), timberMat);
  officeCore.position.set(0, 2.35, -0.05);
  officeCore.castShadow = true;
  officeCore.receiveShadow = true;
  building.add(officeCore);

  // Office front porch deck + steps + framed mullion window + door
  const porchDeck = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.24, 1.8), timberMat);
  porchDeck.position.set(0, 0.22, 4.7);
  porchDeck.receiveShadow = true;
  building.add(porchDeck);

  const officeDoor = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.15, 0.12), darkSteel);
  officeDoor.position.set(-1.6, 1.38, 3.86);
  building.add(officeDoor);

  const officeWin = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.3, 0.12), windowWarm);
  officeWin.position.set(0.95, 2.0, 3.86);
  const winMullionV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 0.15), darkSteel);
  winMullionV.position.set(0.95, 2.0, 3.88);
  const winMullionH = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.08, 0.15), darkSteel);
  winMullionH.position.set(0.95, 2.0, 3.88);
  building.add(officeWin, winMullionV, winMullionH);

  // Roof chimney flue + satellite dish on office
  const flue = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.2, 8), darkSteel);
  flue.position.set(-1.6, 6.2, -1.6);
  flue.castShadow = true;
  building.add(flue);

  // Front fascia header + half-rolled-up roller shutter doors on both bays!
  const frontHeader = new THREE.Mesh(new THREE.BoxGeometry(27.0, 1.1, 0.46), creamWall);
  frontHeader.position.set(0, 4.35, 4.15);
  frontHeader.castShadow = true;
  building.add(frontHeader);

  for (const bx of [-7.9, 7.9]) {
    const roller = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.92, 0.24), shutterMat);
    roller.position.set(bx, 3.65, 4.12);
    roller.castShadow = true;
    building.add(roller);
  }

  // Grand pitched gable corrugated iron roof + cantilevered front apron canopy
  const mainRoof = buildGableRoof(28.4, 9.6, 1.75, redRoof, darkSteel);
  mainRoof.position.set(0, 4.82, 0.15);
  building.add(mainRoof);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(28.4, 0.24, 4.6), redRoof);
  canopy.position.set(0, 4.22, 6.3);
  canopy.rotation.x = 0.06;
  canopy.castShadow = true;
  building.add(canopy);

  // Downspouts & structural steel canopy columns with amber/green safety bollards
  for (const px of [-12.9, -3.0, 3.0, 12.9]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.15, 0.28), darkSteel);
    col.position.set(px, 2.08, 8.05);
    col.castShadow = true;
    building.add(col);

    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.92, 8), amberTrim);
    bollard.position.set(px, 0.46, 8.55);
    bollard.castShadow = true;
    building.add(bollard);
  }

  // Bay color trims + crisp hanging signs
  const garageTrim = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.24, 0.54), amberTrim);
  garageTrim.position.set(-7.9, 3.92, 4.2);
  const depotTrim = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.24, 0.54), greenTrim);
  depotTrim.position.set(7.9, 3.92, 4.2);
  building.add(garageTrim, depotTrim);

  const mainSign = new THREE.Mesh(
    new THREE.BoxGeometry(10.8, 1.5, 0.18),
    new THREE.MeshBasicMaterial({
      map: createSignTexture('BACKCOUNTRY COURIERS HQ', '#1c2227', '#f4ead6', '#e6a83a'),
    })
  );
  mainSign.position.set(0, 6.25, 4.5);
  building.add(mainSign);

  const garSign = new THREE.Mesh(
    new THREE.BoxGeometry(6.0, 0.88, 0.14),
    new THREE.MeshBasicMaterial({
      map: createSignTexture('GARAGE & WORKSHOP', '#261e12', '#f5b547'),
    })
  );
  garSign.position.set(-7.9, 4.35, 8.65);
  building.add(garSign);

  const depSign = new THREE.Mesh(
    new THREE.BoxGeometry(6.0, 0.88, 0.14),
    new THREE.MeshBasicMaterial({
      map: createSignTexture('DELIVERY DEPOT', '#12241a', '#63e398'),
    })
  );
  depSign.position.set(7.9, 4.35, 8.65);
  building.add(depSign);

  // Overhead warm shop lights inside both bays
  for (const bx of [-7.9, 7.9]) {
    for (const sx of [-2.2, 2.2]) {
      const fixture = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 0.18, 8), lampGlow);
      fixture.position.set(bx + sx, 3.8, 1.2);
      building.add(fixture);
    }
  }

  // === GARAGE INTERIOR DETAILS: 2-post lift frame, workbench, rolling chest, compressor, spare tires ===
  for (const lx of [-10.0, -5.8]) {
    const liftPost = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.3, 0.24), new THREE.MeshStandardMaterial({ color: 0x3b6c9c, roughness: 0.45, metalness: 0.45 }));
    liftPost.position.set(lx, 1.65, -0.4);
    liftPost.castShadow = true;
    building.add(liftPost);
  }
  const bench = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.96, 0.9), timberMat);
  bench.position.set(-9.6, 0.48, -3.0);
  bench.castShadow = true;
  building.add(bench);

  const toolbox = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 1.28, 0.72),
    new THREE.MeshStandardMaterial({ color: 0xcc3828, roughness: 0.42, metalness: 0.25 })
  );
  toolbox.position.set(-5.0, 0.64, -2.9);
  toolbox.castShadow = true;
  building.add(toolbox);

  const compressor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 1.1, 10),
    new THREE.MeshStandardMaterial({ color: 0x385e8c, roughness: 0.4, metalness: 0.5 })
  );
  compressor.rotation.z = Math.PI / 2;
  compressor.position.set(-12.1, 0.42, -2.9);
  building.add(compressor);

  // Stacked spare offroad tires against back wall
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x202225, roughness: 0.92 });
  for (let i = 0; i < 4; i++) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.14, 7, 12), tireMat);
    t.rotation.x = Math.PI / 2;
    t.position.set(-12.1, 0.2 + i * 0.26, -1.2);
    building.add(t);
  }

  // === DEPOT INTERIOR DETAILS: Elevated loading dock, stacked pallets, crates, blue tarp freight, cones ===
  const dock = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.68, 2.4), concreteFloor);
  dock.position.set(8.0, 0.34, -2.4);
  dock.receiveShadow = true;
  building.add(dock);

  const crateMat = new THREE.MeshStandardMaterial({
    color: 0xc59758,
    map: pbr.timber.map,
    normalMap: pbr.timber.normalMap,
    roughnessMap: pbr.timber.roughnessMap,
    roughness: 0.86,
    flatShading: true,
  });
  const tarpMat = new THREE.MeshStandardMaterial({ color: 0x386688, roughness: 0.72 });
  const crateDefs: Array<[number, number, number, number, number, number, THREE.Material]> = [
    [10.8, 1.18, -2.4, 1.1, 1.0, 1.1, crateMat],
    [10.8, 2.08, -2.4, 0.88, 0.8, 0.88, crateMat],
    [9.2, 1.15, -2.4, 1.05, 0.95, 1.0, tarpMat],
    [11.4, 0.56, 0.4, 0.96, 0.96, 0.96, crateMat],
    [11.4, 1.48, 0.4, 0.78, 0.78, 0.78, crateMat],
  ];
  for (const [cx, cy, cz, sx, sy, sz, mat] of crateDefs) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    c.position.set(cx, cy, cz);
    c.castShadow = true;
    c.receiveShadow = true;
    building.add(c);
  }

  // Pair of orange safety cones flanking Depot entrance
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xe85a2a, roughness: 0.55 });
  for (const cx of [4.2, 11.8]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.58, 7), coneMat);
    cone.position.set(cx, 0.36, 7.6);
    cone.castShadow = true;
    building.add(cone);
  }

  // Two classic NZ rainwater tanks tucked behind west side of HQ
  const tank1 = buildWaterTank(tankGreen, darkSteel);
  tank1.position.set(-15.0, 0, -2.0);
  const tank2 = buildWaterTank(tankGreen, darkSteel);
  tank2.position.set(-15.0, 0, 0.6);
  building.add(tank1, tank2);

  // Split-rail timber fencing framing the HQ yard flanks
  hq.add(buildFenceRun(-24, -15, -24, 14, baseY, timberMat));
  hq.add(buildFenceRun(24, -15, 24, 14, baseY, timberMat));
  hq.add(buildFenceRun(-24, -15, -14, -15, baseY, timberMat));
  hq.add(buildFenceRun(14, -15, 24, -15, baseY, timberMat));

  // Yard corner floodlight poles
  for (const [fx, fz] of [[-18, 10], [21, 10]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.14, 6.2, 7), darkSteel);
    pole.position.set(fx, baseY + 3.1, fz);
    pole.castShadow = true;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.28, 0.32), lampGlow);
    head.position.set(fx, baseY + 6.2, fz);
    hq.add(pole, head);
  }

  hq.add(building);

  // === COVERED RURAL FUEL ISLAND (East apron beside HQ) ===
  const fuelGroup = new THREE.Group();
  fuelGroup.position.set(HQ_ZONES.fuelPad.x + 2.6, baseY, HQ_ZONES.fuelPad.z);

  const islandBase = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.22, 5.4), concreteFloor);
  islandBase.position.y = 0.11;
  fuelGroup.add(islandBase);

  const fRoof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.22, 6.6), redRoof);
  fRoof.position.set(-1.1, 3.85, 0);
  fRoof.castShadow = true;
  fuelGroup.add(fRoof);

  for (const sz of [-2.4, 2.4]) {
    const fPost = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.8, 0.22), darkSteel);
    fPost.position.set(0.3, 1.9, sz);
    fPost.castShadow = true;
    fuelGroup.add(fPost);
  }

  for (const pz of [-1.2, 1.2]) {
    const pump = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 1.75, 0.65),
      new THREE.MeshStandardMaterial({ color: 0xcf412c, roughness: 0.45, metalness: 0.22 })
    );
    pump.position.set(0.3, 1.05, pz);
    pump.castShadow = true;
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.34, 0.72), creamWall);
    top.position.set(0.3, 2.08, pz);
    fuelGroup.add(pump, top);
  }
  hq.add(fuelGroup);

  // === PAINTED DRIVE-IN PARKING BAYS & GLOWING INTERACTIVE RINGS ===
  const garageBayLines = createParkingBayLines(6.4, 8.2, 0xf0a73c);
  garageBayLines.position.set(HQ_ZONES.garagePad.x, HQ_ZONES.garagePad.y + 0.15, HQ_ZONES.garagePad.z);
  hq.add(garageBayLines);

  const depotBayLines = createParkingBayLines(6.4, 8.2, 0x58d48c);
  depotBayLines.position.set(HQ_ZONES.depotPad.x, HQ_ZONES.depotPad.y + 0.15, HQ_ZONES.depotPad.z);
  hq.add(depotBayLines);

  const garageRing = createGroundRing(2.8, 0xf0a73c);
  garageRing.position.set(HQ_ZONES.garagePad.x, HQ_ZONES.garagePad.y + 0.17, HQ_ZONES.garagePad.z);
  hq.add(garageRing);

  const depotRing = createGroundRing(2.8, 0x58d48c);
  depotRing.position.set(HQ_ZONES.depotPad.x, HQ_ZONES.depotPad.y + 0.17, HQ_ZONES.depotPad.z);
  hq.add(depotRing);

  const fuelRing = createGroundRing(2.5, 0x56b9d0);
  fuelRing.position.set(HQ_ZONES.fuelPad.x, HQ_ZONES.fuelPad.y + 0.12, HQ_ZONES.fuelPad.z);
  hq.add(fuelRing);

  parent.add(hq);
  return [garageRing, depotRing, fuelRing];
}

/** 8 Richly Detailed NZ Backcountry Delivery Building Archetypes */
export function buildClientBuilding(parent: THREE.Group, client: ClientLocation): void {
  const g = new THREE.Group();
  g.position.copy(client.position);
  g.rotation.y = client.yaw;

  const pbr = getPbrTextures();
  const wallColors: Record<ClientLocation['style'], number> = {
    cabin: 0x825e40,
    homestead: 0xe6dfd0,
    lookout: 0x7c6a57,
    store: 0xdccbb2,
    sawmill: 0x6f553c,
    barn: 0x9b3a2e,
    station: 0xd6dde2,
    camp: 0x5c7356,
  };
  const roofColors: Record<ClientLocation['style'], number> = {
    cabin: 0x3a5f44,
    homestead: 0xb04837,
    lookout: 0xba5a34,
    store: 0x386178,
    sawmill: 0x5c6368,
    barn: 0x454b52,
    station: 0x3a424a,
    camp: 0x9e4b34,
  };

  const isWood = client.style === 'cabin' || client.style === 'sawmill' || client.style === 'barn' || client.style === 'camp';
  const wallSet = isWood ? pbr.timber : pbr.plasterWall;

  const wallMat = new THREE.MeshStandardMaterial({
    color: wallColors[client.style],
    map: wallSet.map,
    normalMap: wallSet.normalMap,
    roughnessMap: wallSet.roughnessMap,
    roughness: 0.88,
    flatShading: true,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: roofColors[client.style],
    map: pbr.corrugatedIron.map,
    normalMap: pbr.corrugatedIron.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: pbr.corrugatedIron.roughnessMap,
    roughness: 0.56,
    metalness: 0.40,
    flatShading: true,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x2c3238,
    roughness: 0.55,
    metalness: 0.5,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x7c5a3b,
    map: pbr.timber.map,
    normalMap: pbr.timber.normalMap,
    roughness: 0.9,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x747b80,
    map: pbr.rock.map,
    normalMap: pbr.rock.normalMap,
    roughness: 0.92,
    flatShading: true,
  });
  const winMat = new THREE.MeshStandardMaterial({
    color: 0xffe49e,
    emissive: 0xffc454,
    emissiveIntensity: 0.65,
    roughness: 0.16,
  });
  const tankMat = new THREE.MeshStandardMaterial({
    color: 0x456347,
    map: pbr.corrugatedIron.map,
    roughness: 0.64,
    metalness: 0.25,
  });

  if (client.style === 'lookout') {
    // Tall braced alpine fire-watch tower with concrete piers, catwalk, rails, antenna & solar panel
    for (const sx of [-2.0, 2.0]) {
      for (const sz of [-2.0, 2.0]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.5, 0.65), stoneMat);
        pier.position.set(sx, 0.25, sz);
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.4, 0.28), trimMat);
        leg.position.set(sx, 2.4, sz);
        leg.castShadow = true;
        g.add(pier, leg);
      }
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.28, 5.8), woodMat);
    deck.position.y = 4.6;
    deck.castShadow = true;
    g.add(deck);

    // Catwalk handrail posts
    for (const s of [-2.75, 2.75]) {
      const rA = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.08, 0.08), trimMat);
      rA.position.set(0, 5.55, s);
      const rB = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 5.6), trimMat);
      rB.position.set(s, 5.55, 0);
      g.add(rA, rB);
    }

    const cab = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.5, 3.8), wallMat);
    cab.position.y = 5.95;
    cab.castShadow = true;
    g.add(cab);

    const winBand = new THREE.Mesh(new THREE.BoxGeometry(3.92, 0.95, 3.92), winMat);
    winBand.position.y = 6.25;
    g.add(winBand);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.6, 1.5, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 7.95;
    roof.castShadow = true;
    g.add(roof);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 3.6, 6), trimMat);
    mast.position.set(1.4, 9.6, -1.2);
    g.add(mast);
  } else if (client.style === 'station') {
    // High-country alpine weather & radio relay station + solar array + radio dish tower
    const pad = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.25, 8.2), stoneMat);
    pad.position.y = 0.12;
    g.add(pad);

    const mod = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.9, 3.8), wallMat);
    mod.position.set(-0.6, 1.65, -0.6);
    mod.castShadow = true;
    mod.receiveShadow = true;
    const mRoof = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.24, 4.3), roofMat);
    mRoof.position.set(-0.6, 3.22, -0.6);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.0, 0.12), trimMat);
    door.position.set(-1.8, 1.25, 1.32);
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.85, 0.12), winMat);
    win.position.set(0.7, 1.75, 1.32);
    g.add(mod, mRoof, door, win);

    // Tilted Solar Panel Rack
    const solarMat = new THREE.MeshStandardMaterial({ color: 0x1e385c, roughness: 0.2, metalness: 0.65 });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.10, 1.9), solarMat);
    panel.position.set(3.2, 1.35, 1.6);
    panel.rotation.x = 0.48;
    panel.castShadow = true;
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.2, 0.2), trimMat);
    stand.position.set(3.2, 0.7, 1.6);
    g.add(panel, stand);

    // Tall radio tower with orange top beacon
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.35, 9.5, 4), trimMat);
    tower.position.set(3.4, 4.8, -2.1);
    tower.castShadow = true;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), new THREE.MeshStandardMaterial({ color: 0xff4422, emissive: 0xff3311, emissiveIntensity: 1.5 }));
    beacon.position.set(3.4, 9.7, -2.1);
    g.add(tower, beacon);
  } else if (client.style === 'barn') {
    // Classic red-oxide NZ woolshed / hay barn + double sliding doors + round hay bales
    const body = new THREE.Mesh(new THREE.BoxGeometry(9.6, 4.2, 6.8), wallMat);
    body.position.y = 2.1;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const roof = buildGableRoof(10.6, 7.6, 1.85, roofMat, trimMat);
    roof.position.y = 4.2;
    g.add(roof);

    for (const sx of [-1.25, 1.25]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(2.3, 3.0, 0.14), woodMat);
      door.position.set(sx, 1.5, 3.44);
      g.add(door);
    }

    const hayMat = new THREE.MeshStandardMaterial({ color: 0xc2a24e, roughness: 0.95, flatShading: true });
    for (const [hx, hz] of [[6.2, 1.2], [6.2, -0.6], [6.2, 0.3]]) {
      const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 1.15, 10), hayMat);
      bale.rotation.z = Math.PI / 2;
      bale.position.set(hx, hx === 6.2 && hz === 0.3 ? 1.75 : 0.72, hz);
      bale.castShadow = true;
      g.add(bale);
    }

    const tank = buildWaterTank(tankMat, trimMat);
    tank.position.set(-6.2, 0, -1.6);
    g.add(tank);
  } else if (client.style === 'sawmill') {
    // Open-bay timber mill shed + stacked log deck + lumber piles
    const back = new THREE.Mesh(new THREE.BoxGeometry(11.4, 4.2, 0.4), wallMat);
    back.position.set(0, 2.1, -3.4);
    back.castShadow = true;
    g.add(back);
    for (const sx of [-5.5, 0, 5.5]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.2, 0.32), trimMat);
      post.position.set(sx, 2.1, 3.2);
      post.castShadow = true;
      g.add(post);
    }
    const roof = buildGableRoof(12.2, 7.6, 1.65, roofMat, trimMat);
    roof.position.y = 4.2;
    g.add(roof);

    // Stacked milled pine logs beside mill
    const logGeo = new THREE.CylinderGeometry(0.34, 0.36, 5.2, 8);
    logGeo.rotateZ(Math.PI / 2);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3 - row; col++) {
        const log = new THREE.Mesh(logGeo, woodMat);
        log.position.set(0, 0.34 + row * 0.62, 6.2 + col * 0.72 + row * 0.36);
        log.castShadow = true;
        g.add(log);
      }
    }
  } else if (client.style === 'camp') {
    // Holiday camp cluster: main reception hut + timber picnic deck + small A-frame cabin
    const body = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.8, 4.8), wallMat);
    body.position.set(-2.0, 1.4, 0);
    body.castShadow = true;
    const roof = buildGableRoof(7.6, 5.5, 1.45, roofMat, trimMat);
    roof.position.set(-2.0, 2.8, 0);
    const win = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.9, 0.1), winMat);
    win.position.set(-2.0, 1.5, 2.42);
    g.add(body, roof, win);

    const aFrame = new THREE.Mesh(new THREE.ConeGeometry(2.4, 3.4, 4), roofMat);
    aFrame.rotation.y = Math.PI / 4;
    aFrame.position.set(4.6, 1.7, -0.4);
    aFrame.castShadow = true;
    g.add(aFrame);
  } else {
    // Detailed NZ Cabin / Homestead / General Store with pitched gable roof, covered verandah, chimney & water tank!
    const w = client.style === 'homestead' ? 9.2 : client.style === 'store' ? 8.2 : 6.4;
    const d = client.style === 'store' ? 5.8 : 5.2;
    const h = 3.1;

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    body.position.y = h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const roof = buildGableRoof(w + 1.0, d + 1.0, 1.55, roofMat, trimMat);
    roof.position.y = h;
    g.add(roof);

    // Covered front verandah / store awning
    const porchFloor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, 1.8), woodMat);
    porchFloor.position.set(0, 0.12, d * 0.5 + 0.85);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.14, 2.0), roofMat);
    awning.position.set(0, 2.65, d * 0.5 + 0.95);
    awning.rotation.x = 0.12;
    awning.castShadow = true;
    g.add(porchFloor, awning);
    for (const px of [-w * 0.44, 0, w * 0.44]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.45, 0.14), woodMat);
      post.position.set(px, 1.35, d * 0.5 + 1.65);
      post.castShadow = true;
      g.add(post);
    }

    // Front door & warm glowing windows
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.05, 0.12), trimMat);
    door.position.set(0, 1.15, d * 0.5 + 0.04);
    g.add(door);

    for (const sx of [-w * 0.3, w * 0.3]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.95, 0.1), winMat);
      win.position.set(sx, 1.72, d * 0.5 + 0.04);
      g.add(win);
    }

    // Stone chimney + NZ rainwater tank
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.82, 2.8, 0.82), stoneMat);
    chimney.position.set(w * 0.32, h + 1.2, -d * 0.22);
    chimney.castShadow = true;
    g.add(chimney);

    const tank = buildWaterTank(tankMat, trimMat);
    tank.position.set(-w * 0.5 - 1.35, 0, -0.8);
    g.add(tank);

    if (client.style === 'store') {
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(5.6, 0.95, 0.14),
        new THREE.MeshBasicMaterial({
          map: createSignTexture('GENERAL STORE', '#1d3442', '#f7ecd6'),
        })
      );
      sign.position.set(0, 3.15, d * 0.5 + 1.98);
      g.add(sign);
    }
  }

  parent.add(g);
}
