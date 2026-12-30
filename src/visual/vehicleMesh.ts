import * as THREE from 'three';
import { VehicleConfig } from '../types';
import { VehiclePhysics } from '../physics/vehiclePhysics';
import { getPbrTextures } from './pbrTextures';

interface SuspensionRig {
  wheelIndex: number;
  armAnchorLocal: THREE.Vector3;
  shockTopLocal: THREE.Vector3;
  armMesh: THREE.Mesh;
  shockMesh: THREE.Mesh;
  springMesh: THREE.Mesh;
}

const UP_VEC = new THREE.Vector3(0, 1, 0);

/** Create a beveled 3D body panel by extruding a 2D (z, y) side profile centered along X */
function extrudeSideProfile(
  pointsZY: Array<[number, number]>,
  widthX: number,
  bevelSize = 0.04,
  bevelThickness = 0.04,
  bevelSegments = 2
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Map shape X -> world Z, shape Y -> world Y
  shape.moveTo(pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i++) {
    shape.lineTo(pointsZY[i][0], pointsZY[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, widthX - bevelThickness * 2),
    bevelEnabled: bevelSize > 0,
    bevelSize,
    bevelThickness,
    bevelSegments,
  });
  // Center along Z (extrude axis) then rotate so shape X aligns with +Z (forward)
  geo.translate(0, 0, -(widthX - bevelThickness * 2) * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth curved tubular steel rail/rollcage/exhaust/snorkel */
function createTube(
  points: Array<[number, number, number]>,
  radius: number,
  material: THREE.Material,
  tubularSegments = 16,
  radialSegments = 8
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    'catmullrom',
    0.25
  );
  const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Helper to orient a unit-length Y-cylinder mesh between two points in local vehicle space */
function positionLinkBetween(
  mesh: THREE.Mesh,
  a: THREE.Vector3,
  b: THREE.Vector3
): void {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.02, dir.length());
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(UP_VEC, dir.normalize());
}

export class VehicleMesh {
  public readonly root = new THREE.Group();
  private readonly wheelPivots: THREE.Group[] = [];
  private readonly wheelMeshes: THREE.Group[] = [];
  private readonly suspRigs: SuspensionRig[] = [];
  private readonly headlightMat: THREE.MeshStandardMaterial;
  private readonly brakeLightMat: THREE.MeshStandardMaterial;
  private readonly reverseLightMat: THREE.MeshStandardMaterial;
  private readonly config: VehicleConfig;
  private handlebarPivot: THREE.Group | null = null;
  private steeringWheelMesh: THREE.Group | null = null;
  private cargoGroup: THREE.Group;
  private bodyPaintMat: THREE.MeshPhysicalMaterial | null = null;
  private readonly rimMats: THREE.MeshStandardMaterial[] = [];
  private readonly headlightBeams: THREE.SpotLight[] = [];
  private readonly lightCones: THREE.Mesh[] = [];
  private readonly contactAoMesh: THREE.Mesh;
  private readonly wheelContactShadows: THREE.Mesh[] = [];

  constructor(config: VehicleConfig) {
    this.config = config;

    this.headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfff6dc,
      emissive: 0xffe09c,
      emissiveIntensity: 1.15,
      roughness: 0.14,
      metalness: 0.1,
    });
    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: 0x991f1f,
      emissive: 0xff2614,
      emissiveIntensity: 0.18,
      roughness: 0.25,
    });
    this.reverseLightMat = new THREE.MeshStandardMaterial({
      color: 0xe2e6ea,
      emissive: 0xffffff,
      emissiveIntensity: 0.0,
      roughness: 0.25,
    });

    const chassisGroup = new THREE.Group();
    if (config.bodyStyle === 'atv') {
      this.buildQuadAtvChassis(chassisGroup);
    } else if (config.bodyStyle === 'ssv') {
      this.buildSsvChassis(chassisGroup);
    } else {
      this.buildUteChassis(chassisGroup);
    }

    // Visual delivery cargo bundle (shown only while carrying an active order)
    this.cargoGroup = this.buildCargoVisual(config.bodyStyle);
    this.cargoGroup.visible = false;
    chassisGroup.add(this.cargoGroup);

    // Dynamic headlight SpotLights + subtle volumetric dust cones
    this.buildHeadlightBeams(chassisGroup, config.bodyStyle);

    // Soft radial-gradient underbody contact AO shadow plane + 4 crisp per-wheel tire contact shadows
    this.contactAoMesh = this.buildContactAoPlane(config);
    this.root.add(this.contactAoMesh);
    this.buildWheelContactShadows(config);

    this.root.add(chassisGroup);

    // Build 4 articulated wheels + live suspension coilover struts & A-arms
    const armMat = new THREE.MeshStandardMaterial({
      color: 0x2f353b,
      roughness: 0.55,
      metalness: 0.62,
    });
    const shockBodyMat = new THREE.MeshStandardMaterial({
      color: 0xc8ced4,
      roughness: 0.28,
      metalness: 0.85,
    });
    const springColor =
      config.bodyStyle === 'ssv'
        ? 0xe8a825
        : config.bodyStyle === 'atv'
          ? 0xd63e2e
          : 0xd99b26;
    const springMat = new THREE.MeshStandardMaterial({
      color: springColor,
      roughness: 0.42,
      metalness: 0.35,
    });

    const armGeo = new THREE.CylinderGeometry(
      config.bodyStyle === 'atv' ? 0.022 : 0.032,
      config.bodyStyle === 'atv' ? 0.024 : 0.035,
      1,
      6
    );
    const shockGeo = new THREE.CylinderGeometry(
      config.bodyStyle === 'atv' ? 0.020 : 0.028,
      config.bodyStyle === 'atv' ? 0.020 : 0.028,
      1,
      8
    );
    const springGeo = new THREE.CylinderGeometry(
      config.bodyStyle === 'atv' ? 0.036 : 0.052,
      config.bodyStyle === 'atv' ? 0.036 : 0.052,
      0.56,
      8
    );

    for (let i = 0; i < config.wheels.length; i++) {
      const spec = config.wheels[i];
      const pivot = new THREE.Group();
      pivot.position.copy(spec.localPos);

      const wheelVisual = this.createWheelGeometry(
        spec.radius,
        spec.width,
        config.bodyStyle,
        spec.isLeft
      );
      pivot.add(wheelVisual);
      this.root.add(pivot);

      this.wheelPivots.push(pivot);
      this.wheelMeshes.push(wheelVisual);

      // Articulated control arm + coilover strut connecting chassis to wheel hub
      const inwardSign = spec.isLeft ? -1 : 1;
      const armAnchorLocal = new THREE.Vector3(
        spec.localPos.x + inwardSign * (config.bodyStyle === 'atv' ? 0.34 : 0.48),
        spec.localPos.y - (config.bodyStyle === 'atv' ? 0.14 : 0.18),
        spec.localPos.z
      );
      const shockTopLocal = new THREE.Vector3(
        spec.localPos.x + inwardSign * (config.bodyStyle === 'atv' ? 0.24 : 0.32),
        spec.localPos.y + (config.bodyStyle === 'atv' ? 0.28 : 0.32),
        spec.localPos.z
      );

      const armMesh = new THREE.Mesh(armGeo, armMat);
      armMesh.castShadow = true;
      const shockMesh = new THREE.Mesh(shockGeo, shockBodyMat);
      const springMesh = new THREE.Mesh(springGeo, springMat);
      shockMesh.castShadow = true;
      this.root.add(armMesh, shockMesh, springMesh);

      this.suspRigs.push({
        wheelIndex: i,
        armAnchorLocal,
        shockTopLocal,
        armMesh,
        shockMesh,
        springMesh,
      });
    }
  }

  // =========================================================================
  // 1. SOUTHERN CRUISER 2.8D — Beveled 70-Series / Hilux 4x4 Flatbed Ute
  // =========================================================================
  private buildUteChassis(chassisGroup: THREE.Group): void {
    const pbr = getPbrTextures();
    const bodyPaint = new THREE.MeshPhysicalMaterial({
      color: 0xd45b38,
      roughness: 0.32,
      metalness: 0.16,
      clearcoat: 0.72,
      clearcoatRoughness: 0.20,
      flatShading: true,
    });
    this.bodyPaintMat = bodyPaint;
    const roofCream = new THREE.MeshPhysicalMaterial({
      color: 0xf1eadb,
      roughness: 0.40,
      metalness: 0.08,
      clearcoat: 0.42,
      clearcoatRoughness: 0.28,
      flatShading: true,
    });
    const darkSteel = new THREE.MeshStandardMaterial({
      color: 0x292e34,
      normalMap: pbr.steel.normalMap,
      roughnessMap: pbr.steel.roughnessMap,
      roughness: 0.50,
      metalness: 0.62,
      flatShading: true,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd0d6dc,
      roughness: 0.22,
      metalness: 0.88,
    });
    const woodTray = new THREE.MeshStandardMaterial({
      color: 0x9c754d,
      map: pbr.timber.map,
      normalMap: pbr.timber.normalMap,
      roughnessMap: pbr.timber.roughnessMap,
      roughness: 0.86,
      flatShading: true,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x1a2c3a,
      roughness: 0.07,
      metalness: 0.20,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });
    const amberMat = new THREE.MeshStandardMaterial({
      color: 0xf29f24,
      emissive: 0xe68410,
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });

    // Twin ladder-frame rails + front/rear crossmembers
    for (const sx of [-0.46, 0.46]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 4.46), darkSteel);
      rail.position.set(sx, 0.06, 0.02);
      rail.castShadow = true;
      chassisGroup.add(rail);
    }
    const skidPlate = new THREE.Mesh(
      extrudeSideProfile(
        [
          [1.62, -0.05],
          [2.16, 0.14],
          [2.22, 0.20],
          [1.56, 0.01],
        ],
        0.92,
        0.01,
        0.01,
        1
      ),
      chromeMat
    );
    chassisGroup.add(skidPlate);

    // Side rock-slider steps along cab
    for (const sx of [-0.88, 0.88]) {
      const step = createTube(
        [
          [sx * 0.88, 0.08, 0.92],
          [sx, 0.08, 0.72],
          [sx, 0.08, -0.35],
          [sx * 0.88, 0.08, -0.52],
        ],
        0.042,
        darkSteel,
        12,
        7
      );
      chassisGroup.add(step);
    }

    // Sculpted beveled front hood & fender nose (+Z = forward)
    const hoodGeo = extrudeSideProfile(
      [
        [0.72, 0.20],
        [2.22, 0.20],
        [2.26, 0.66],
        [2.18, 0.76],
        [1.55, 0.80],
        [0.72, 0.84],
      ],
      1.74,
      0.045,
      0.045,
      2
    );
    const hood = new THREE.Mesh(hoodGeo, bodyPaint);
    hood.castShadow = true;
    hood.receiveShadow = true;
    chassisGroup.add(hood);

    // Subtle hood power bulge / air intake scoop
    const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.62), darkSteel);
    hoodVent.position.set(0, 0.82, 1.48);
    hoodVent.rotation.x = 0.05;
    chassisGroup.add(hoodVent);

    // Sculpted Single-Cab Lower Body (door profile with crisp beltline)
    const cabLowerGeo = extrudeSideProfile(
      [
        [-0.50, 0.18],
        [0.82, 0.18],
        [0.82, 0.84],
        [-0.50, 0.84],
      ],
      1.78,
      0.04,
      0.04,
      2
    );
    const cabLower = new THREE.Mesh(cabLowerGeo, bodyPaint);
    cabLower.castShadow = true;
    cabLower.receiveShadow = true;
    chassisGroup.add(cabLower);

    // Door panel crease + chrome door handles
    for (const sx of [-0.90, 0.90]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.16), chromeMat);
      handle.position.set(sx, 0.68, -0.22);
      chassisGroup.add(handle);
    }

    // Flared wheel arches (front fenders)
    for (const sx of [-0.88, 0.88]) {
      const arch = createTube(
        [
          [sx, 0.18, 1.98],
          [sx, 0.56, 1.78],
          [sx, 0.64, 1.48],
          [sx, 0.56, 1.18],
          [sx, 0.18, 0.98],
        ],
        0.068,
        darkSteel,
        14,
        6
      );
      chassisGroup.add(arch);
    }

    // Angled Greenhouse / Pillars + Heritage Cream Roof Cap
    const glassGeo = extrudeSideProfile(
      [
        [-0.44, 0.80],
        [0.74, 0.80],
        [0.52, 1.40],
        [-0.40, 1.40],
      ],
      1.56,
      0.02,
      0.02,
      1
    );
    const greenhouse = new THREE.Mesh(glassGeo, glassMat);
    greenhouse.castShadow = true;
    chassisGroup.add(greenhouse);

    // Cream A-pillars & B-pillars framing the glass cleanly
    for (const sx of [-0.79, 0.79]) {
      const aPillar = createTube(
        [
          [sx, 0.82, 0.75],
          [sx * 0.97, 1.40, 0.52],
        ],
        0.04,
        roofCream,
        6,
        6
      );
      const bPillar = createTube(
        [
          [sx, 0.82, -0.43],
          [sx * 0.97, 1.40, -0.40],
        ],
        0.055,
        bodyPaint,
        6,
        6
      );
      chassisGroup.add(aPillar, bPillar);

      // Wing mirrors on tubular stalks
      const stalk = createTube(
        [
          [sx, 0.88, 0.56],
          [sx * 1.24, 0.92, 0.54],
        ],
        0.018,
        darkSteel,
        4,
        5
      );
      const mirrorHousing = new THREE.Mesh(
        new THREE.BoxGeometry(0.10, 0.22, 0.14),
        darkSteel
      );
      mirrorHousing.position.set(sx * 1.26, 0.98, 0.53);
      mirrorHousing.castShadow = true;
      chassisGroup.add(stalk, mirrorHousing);
    }

    // Beveled Cream Roof Cap + subtle drip gutter & radio whip antenna
    const roofGeo = extrudeSideProfile(
      [
        [-0.44, 1.38],
        [0.56, 1.38],
        [0.53, 1.50],
        [-0.42, 1.50],
      ],
      1.68,
      0.035,
      0.035,
      2
    );
    const roofCap = new THREE.Mesh(roofGeo, roofCream);
    roofCap.castShadow = true;
    chassisGroup.add(roofCap);

    // Windshield wipers
    for (const wx of [-0.34, 0.28]) {
      const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 0.03), darkSteel);
      wiper.position.set(wx, 0.87, 0.74);
      wiper.rotation.z = -0.18;
      chassisGroup.add(wiper);
    }

    // Curved snorkel up passenger A-pillar
    const snorkel = createTube(
      [
        [-0.86, 0.72, 1.18],
        [-0.92, 0.76, 0.82],
        [-0.91, 1.48, 0.56],
      ],
      0.048,
      darkSteel,
      14,
      8
    );
    const snorkelRam = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.16, 0.19),
      darkSteel
    );
    snorkelRam.position.set(-0.91, 1.52, 0.54);
    snorkelRam.castShadow = true;
    chassisGroup.add(snorkel, snorkelRam);

    // Classic Heritage Grille Bezel + Slatted Louvers + Round Headlights & Turn Indicators
    const grilleBezel = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 0.42, 0.09),
      roofCream
    );
    grilleBezel.position.set(0, 0.50, 2.26);
    chassisGroup.add(grilleBezel);

    const grilleBack = new THREE.Mesh(
      new THREE.BoxGeometry(1.06, 0.28, 0.10),
      darkSteel
    );
    grilleBack.position.set(0, 0.50, 2.27);
    chassisGroup.add(grilleBack);

    for (const ly of [0.43, 0.50, 0.57]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.026, 0.11), chromeMat);
      slat.position.set(0, ly, 2.28);
      chassisGroup.add(slat);
    }

    for (const sx of [-0.62, 0.62]) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.11, 0.02, 6, 12),
        chromeMat
      );
      ring.position.set(sx, 0.52, 2.31);
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.105, 0.105, 0.06, 12),
        this.headlightMat
      );
      lens.rotation.x = Math.PI / 2;
      lens.position.set(sx, 0.52, 2.29);

      const indicator = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.07, 0.06),
        amberMat
      );
      indicator.position.set(sx * 1.18, 0.36, 2.29);
      chassisGroup.add(ring, lens, indicator);
    }

    // Heavy-Duty Winch Bumper + Curved Tubular Bullbar + Twin Rally Spot Lamps
    const bumper = new THREE.Mesh(
      extrudeSideProfile(
        [
          [2.20, 0.12],
          [2.48, 0.18],
          [2.48, 0.34],
          [2.22, 0.36],
        ],
        1.88,
        0.025,
        0.025,
        1
      ),
      darkSteel
    );
    bumper.castShadow = true;
    chassisGroup.add(bumper);

    const winchDrum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.36, 10),
      chromeMat
    );
    winchDrum.rotation.z = Math.PI / 2;
    winchDrum.position.set(0, 0.25, 2.47);
    chassisGroup.add(winchDrum);

    for (const tx of [-0.46, 0.46]) {
      const hook = new THREE.Mesh(
        new THREE.TorusGeometry(0.055, 0.018, 6, 8),
        new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.4, metalness: 0.4 })
      );
      hook.position.set(tx, 0.16, 2.50);
      chassisGroup.add(hook);
    }

    const bullHoop = createTube(
      [
        [-0.78, 0.32, 2.38],
        [-0.70, 0.72, 2.44],
        [0.0, 0.76, 2.46],
        [0.70, 0.72, 2.44],
        [0.78, 0.32, 2.38],
      ],
      0.036,
      darkSteel,
      18,
      7
    );
    chassisGroup.add(bullHoop);

    for (const sx of [-0.26, 0.26]) {
      const spotBody = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.09, 0.10, 12),
        darkSteel
      );
      spotBody.rotation.x = Math.PI / 2;
      spotBody.position.set(sx, 0.45, 2.44);
      const spotLens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.04, 12),
        this.headlightMat
      );
      spotLens.rotation.x = Math.PI / 2;
      spotLens.position.set(sx, 0.45, 2.49);
      chassisGroup.add(spotBody, spotLens);
    }

    // Flatbed Timber Utility Tray + Drop-sides + Curved Headache Rack
    const trayDeck = new THREE.Mesh(
      new THREE.BoxGeometry(1.90, 0.14, 2.02),
      woodTray
    );
    trayDeck.position.set(0, 0.34, -1.48);
    trayDeck.castShadow = true;
    trayDeck.receiveShadow = true;
    chassisGroup.add(trayDeck);

    // Steel side coaming rails & corner tie-down stakes
    for (const sx of [-0.92, 0.92]) {
      const sidePanel = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.26, 2.02),
        darkSteel
      );
      sidePanel.position.set(sx, 0.48, -1.48);
      sidePanel.castShadow = true;
      chassisGroup.add(sidePanel);

      const railBar = createTube(
        [
          [sx, 0.68, -0.52],
          [sx, 0.68, -2.44],
        ],
        0.025,
        chromeMat,
        6,
        6
      );
      chassisGroup.add(railBar);
    }

    // Rear mudflaps behind back wheels
    for (const sx of [-0.84, 0.84]) {
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.04), darkSteel);
      flap.position.set(sx, 0.12, -2.02);
      chassisGroup.add(flap);
    }

    // Curved tubular headache rack behind cab + protective bars
    const headacheArch = createTube(
      [
        [-0.88, 0.44, -0.52],
        [-0.86, 1.40, -0.52],
        [0.0, 1.44, -0.52],
        [0.86, 1.40, -0.52],
        [0.88, 0.44, -0.52],
      ],
      0.036,
      darkSteel,
      16,
      7
    );
    chassisGroup.add(headacheArch);
    for (const ry of [0.95, 1.18]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.04, 0.04), darkSteel);
      bar.position.set(0, ry, -0.52);
      chassisGroup.add(bar);
    }

    // Mounted spare tire + red steel jerrycan strapped against headache rack
    const spareTire = this.createWheelGeometry(0.37, 0.24, 'ute', true);
    spareTire.rotation.z = Math.PI / 2;
    spareTire.rotation.x = 0.24;
    spareTire.position.set(0.38, 0.64, -0.82);
    chassisGroup.add(spareTire);

    const jerryCan = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.44, 0.36),
      new THREE.MeshStandardMaterial({ color: 0xc93524, roughness: 0.48, metalness: 0.25 })
    );
    jerryCan.position.set(-0.56, 0.64, -0.82);
    jerryCan.castShadow = true;
    chassisGroup.add(jerryCan);

    // Exhaust pipe exiting under rear tray
    const exhaust = createTube(
      [
        [-0.50, 0.04, -0.60],
        [-0.58, 0.08, -1.85],
        [-0.68, 0.14, -2.42],
      ],
      0.042,
      chromeMat,
      10,
      7
    );
    chassisGroup.add(exhaust);

    // Rear steel bumper + recessed brake/reverse/indicator cluster
    const rearBumper = new THREE.Mesh(
      new THREE.BoxGeometry(1.88, 0.20, 0.16),
      darkSteel
    );
    rearBumper.position.set(0, 0.20, -2.48);
    rearBumper.castShadow = true;
    chassisGroup.add(rearBumper);

    for (const sx of [-0.68, 0.68]) {
      const brakeLamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.12, 0.05),
        this.brakeLightMat
      );
      brakeLamp.position.set(sx, 0.22, -2.56);
      const revLamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.13, 0.10, 0.05),
        this.reverseLightMat
      );
      revLamp.position.set(sx * 0.66, 0.22, -2.56);
      chassisGroup.add(brakeLamp, revLamp);
    }
  }

  // =========================================================================
  // 2. HIGHLAND 500 4x4 ATV — Sculpted Utility Quad Bike
  // =========================================================================
  private buildQuadAtvChassis(chassisGroup: THREE.Group): void {
    const pbr = getPbrTextures();
    const bodyGreen = new THREE.MeshPhysicalMaterial({
      color: 0x3b6e4c,
      roughness: 0.34,
      metalness: 0.10,
      clearcoat: 0.62,
      clearcoatRoughness: 0.24,
      flatShading: true,
    });
    this.bodyPaintMat = bodyGreen;
    const darkPlastic = new THREE.MeshStandardMaterial({
      color: 0x202428,
      roughness: 0.72,
      flatShading: true,
    });
    const steelRack = new THREE.MeshStandardMaterial({
      color: 0x2e343a,
      normalMap: pbr.steel.normalMap,
      roughnessMap: pbr.steel.roughnessMap,
      roughness: 0.46,
      metalness: 0.65,
      flatShading: true,
    });
    const alloyMat = new THREE.MeshStandardMaterial({
      color: 0x9aa2a9,
      roughness: 0.36,
      metalness: 0.80,
    });
    const seatVinyl = new THREE.MeshStandardMaterial({
      color: 0x191c20,
      roughness: 0.88,
      flatShading: true,
    });
    const dryBagMat = new THREE.MeshStandardMaterial({
      color: 0xe37632,
      roughness: 0.70,
      flatShading: true,
    });

    // Underbody skid tub + wide textured footwells + exposed engine block
    const skid = new THREE.Mesh(
      extrudeSideProfile(
        [
          [-0.80, -0.02],
          [0.84, -0.02],
          [0.98, 0.16],
          [-0.86, 0.16],
        ],
        0.58,
        0.02,
        0.02,
        1
      ),
      darkPlastic
    );
    skid.castShadow = true;
    chassisGroup.add(skid);

    const footwells = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.07, 0.62), darkPlastic);
    footwells.position.set(0, 0.04, -0.02);
    footwells.castShadow = true;
    chassisGroup.add(footwells);

    // Exposed 500cc engine block + silver cooling fins
    const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.48), alloyMat);
    engineBlock.position.set(0, 0.22, 0.08);
    engineBlock.castShadow = true;
    chassisGroup.add(engineBlock);

    // Sculpted Exhaust pipe routing back under right rear fender
    const exhaust = createTube(
      [
        [-0.18, 0.28, 0.24],
        [-0.28, 0.34, -0.22],
        [-0.24, 0.40, -0.84],
      ],
      0.036,
      alloyMat,
      12,
      7
    );
    const muffler = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.062, 0.38, 10),
      steelRack
    );
    muffler.rotation.x = Math.PI / 2;
    muffler.position.set(-0.24, 0.42, -0.82);
    muffler.castShadow = true;
    chassisGroup.add(exhaust, muffler);

    // Sculpted center tank/nose fairing profile
    const bodyProfile = extrudeSideProfile(
      [
        [-0.90, 0.24],
        [0.98, 0.26],
        [1.04, 0.46],
        [0.72, 0.56],
        [0.34, 0.60],
        [0.10, 0.54],
        [-0.65, 0.50],
        [-0.96, 0.44],
      ],
      0.56,
      0.04,
      0.04,
      2
    );
    const fairing = new THREE.Mesh(bodyProfile, bodyGreen);
    fairing.castShadow = true;
    fairing.receiveShadow = true;
    chassisGroup.add(fairing);

    // Arched flared front & rear mud fenders over all 4 tires
    for (const sx of [-0.46, 0.46]) {
      const fFender = new THREE.Mesh(
        extrudeSideProfile(
          [
            [0.36, 0.42],
            [0.52, 0.54],
            [0.84, 0.55],
            [1.00, 0.42],
            [0.94, 0.38],
            [0.80, 0.49],
            [0.54, 0.48],
            [0.42, 0.38],
          ],
          0.32,
          0.02,
          0.02,
          1
        ),
        bodyGreen
      );
      fFender.position.x = sx;
      fFender.castShadow = true;
      fFender.receiveShadow = true;

      const rFender = new THREE.Mesh(
        extrudeSideProfile(
          [
            [-1.00, 0.42],
            [-0.84, 0.57],
            [-0.48, 0.57],
            [-0.32, 0.42],
            [-0.38, 0.38],
            [-0.52, 0.51],
            [-0.80, 0.51],
            [-0.94, 0.38],
          ],
          0.34,
          0.02,
          0.02,
          1
        ),
        bodyGreen
      );
      rFender.position.x = sx;
      rFender.castShadow = true;
      rFender.receiveShadow = true;
      chassisGroup.add(fFender, rFender);
    }

    // Contoured beveled vinyl saddle seat
    const seatGeo = extrudeSideProfile(
      [
        [-0.64, 0.50],
        [-0.08, 0.50],
        [0.14, 0.62],
        [0.08, 0.68],
        [-0.60, 0.66],
      ],
      0.40,
      0.045,
      0.045,
      2
    );
    const seat = new THREE.Mesh(seatGeo, seatVinyl);
    seat.castShadow = true;
    chassisGroup.add(seat);

    // Curved tubular front brush guard bullbar
    const bullBar = createTube(
      [
        [-0.50, 0.24, 1.00],
        [-0.50, 0.44, 1.08],
        [0.0, 0.46, 1.12],
        [0.50, 0.44, 1.08],
        [0.50, 0.24, 1.00],
      ],
      0.028,
      steelRack,
      16,
      7
    );
    const bullLow = createTube(
      [
        [-0.46, 0.26, 1.06],
        [0.46, 0.26, 1.06],
      ],
      0.024,
      steelRack,
      8,
      6
    );
    chassisGroup.add(bullBar, bullLow);

    // Front & rear tubular utility racks
    const frontRack = createTube(
      [
        [-0.46, 0.60, 0.94],
        [0.46, 0.60, 0.94],
        [0.46, 0.60, 0.56],
        [-0.46, 0.60, 0.56],
        [-0.46, 0.60, 0.94],
      ],
      0.022,
      steelRack,
      18,
      6
    );
    const rearRack = createTube(
      [
        [-0.52, 0.62, -0.52],
        [0.52, 0.62, -0.52],
        [0.52, 0.62, -0.98],
        [-0.52, 0.62, -0.98],
        [-0.52, 0.62, -0.52],
      ],
      0.022,
      steelRack,
      18,
      6
    );
    chassisGroup.add(frontRack, rearRack);

    // Cylindrical rolled high-vis orange drybag strapped on rear rack
    const dryBag = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.13, 0.72, 10),
      dryBagMat
    );
    dryBag.rotation.z = Math.PI / 2;
    dryBag.position.set(0, 0.74, -0.78);
    dryBag.castShadow = true;
    chassisGroup.add(dryBag);

    // Steering-linked handlebars (swept curved tube!) + handguards + headlight pod
    const hbPivot = new THREE.Group();
    hbPivot.position.set(0, 0.56, 0.34);

    const stem = createTube(
      [
        [0, 0, 0.04],
        [0, 0.32, -0.02],
      ],
      0.028,
      steelRack,
      6,
      6
    );
    const bar = createTube(
      [
        [-0.44, 0.35, -0.10],
        [-0.24, 0.37, -0.01],
        [0.0, 0.33, -0.02],
        [0.24, 0.37, -0.01],
        [0.44, 0.35, -0.10],
      ],
      0.020,
      steelRack,
      16,
      6
    );
    hbPivot.add(stem, bar);

    for (const sx of [-0.40, 0.40]) {
      const grip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 0.13, 8),
        seatVinyl
      );
      grip.rotation.z = Math.PI / 2;
      grip.rotation.y = sx > 0 ? 0.32 : -0.32;
      grip.position.set(sx, 0.35, -0.08);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.03), bodyGreen);
      guard.position.set(sx, 0.36, -0.01);
      hbPivot.add(grip, guard);
    }

    const pod = new THREE.Mesh(
      extrudeSideProfile(
        [
          [-0.08, 0.30],
          [0.08, 0.30],
          [0.10, 0.42],
          [-0.06, 0.44],
        ],
        0.26,
        0.02,
        0.02,
        1
      ),
      bodyGreen
    );
    pod.position.set(0, 0, 0.02);
    const podLens = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.08, 0.03), this.headlightMat);
    podLens.position.set(0, 0.36, 0.12);
    hbPivot.add(pod, podLens);

    chassisGroup.add(hbPivot);
    this.handlebarPivot = hbPivot;

    // Fender dual headlights & rear brake light
    for (const sx of [-0.38, 0.38]) {
      const lamp = new THREE.Mesh(
        new THREE.CylinderGeometry(0.062, 0.062, 0.05, 10),
        this.headlightMat
      );
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(sx, 0.42, 0.99);
      chassisGroup.add(lamp);
    }
    const tailLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.075, 0.05),
      this.brakeLightMat
    );
    tailLight.position.set(0, 0.46, -0.99);
    chassisGroup.add(tailLight);
  }

  // =========================================================================
  // 3. TUSSOCK 1000 SSV — Sculpted Wide-Stance Side-by-Side UTV
  // =========================================================================
  private buildSsvChassis(chassisGroup: THREE.Group): void {
    const pbr = getPbrTextures();
    const bodyOchre = new THREE.MeshPhysicalMaterial({
      color: 0xdfb13b,
      roughness: 0.32,
      metalness: 0.14,
      clearcoat: 0.68,
      clearcoatRoughness: 0.22,
      flatShading: true,
    });
    this.bodyPaintMat = bodyOchre;
    const darkCage = new THREE.MeshStandardMaterial({
      color: 0x202429,
      normalMap: pbr.steel.normalMap,
      roughnessMap: pbr.steel.roughnessMap,
      roughness: 0.48,
      metalness: 0.62,
      flatShading: true,
    });
    const trimGrey = new THREE.MeshStandardMaterial({
      color: 0x353b42,
      roughness: 0.80,
      flatShading: true,
    });
    const alloyMat = new THREE.MeshStandardMaterial({
      color: 0xbac2c8,
      roughness: 0.28,
      metalness: 0.85,
    });
    const seatMat = new THREE.MeshStandardMaterial({
      color: 0x1b1e22,
      roughness: 0.88,
      flatShading: true,
    });

    // Lower armored skid tub
    const tub = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.20, 2.94), darkCage);
    tub.position.set(0, 0.08, 0.0);
    tub.castShadow = true;
    chassisGroup.add(tub);

    // Sculpted sloped UTV nose & hood profile
    const noseGeo = extrudeSideProfile(
      [
        [0.48, 0.16],
        [1.56, 0.18],
        [1.62, 0.44],
        [1.46, 0.56],
        [0.92, 0.66],
        [0.48, 0.72],
      ],
      1.38,
      0.04,
      0.04,
      2
    );
    const nose = new THREE.Mesh(noseGeo, bodyOchre);
    nose.castShadow = true;
    nose.receiveShadow = true;
    chassisGroup.add(nose);

    const hoodScoop = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.50), darkCage);
    hoodScoop.position.set(0, 0.64, 1.08);
    hoodScoop.rotation.x = 0.20;
    chassisGroup.add(hoodScoop);

    // Mesh grille + curved bash bar + winch
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.24, 0.06), darkCage);
    grille.position.set(0, 0.36, 1.61);
    chassisGroup.add(grille);

    const bashBar = createTube(
      [
        [-0.64, 0.18, 1.56],
        [-0.58, 0.50, 1.66],
        [0.0, 0.52, 1.70],
        [0.58, 0.50, 1.66],
        [0.64, 0.18, 1.56],
      ],
      0.036,
      darkCage,
      16,
      7
    );
    chassisGroup.add(bashBar);

    // Sculpted side half-doors & rear side-panels
    for (const sx of [-0.66, 0.66]) {
      const door = new THREE.Mesh(
        extrudeSideProfile(
          [
            [-0.44, 0.18],
            [0.54, 0.18],
            [0.54, 0.64],
            [0.18, 0.54],
            [-0.44, 0.62],
          ],
          0.11,
          0.025,
          0.025,
          1
        ),
        bodyOchre
      );
      door.position.x = sx;
      door.castShadow = true;
      chassisGroup.add(door);

      // Arched wheel flares over all 4 corners
      const fFlare = createTube(
        [
          [sx * 1.15, 0.20, 1.48],
          [sx * 1.15, 0.52, 1.24],
          [sx * 1.15, 0.54, 0.90],
          [sx * 1.15, 0.20, 0.66],
        ],
        0.055,
        darkCage,
        12,
        6
      );
      const rFlare = createTube(
        [
          [sx * 1.15, 0.20, -0.62],
          [sx * 1.15, 0.54, -0.88],
          [sx * 1.15, 0.54, -1.24],
          [sx * 1.15, 0.20, -1.48],
        ],
        0.055,
        darkCage,
        12,
        6
      );
      chassisGroup.add(fFlare, rFlare);
    }

    // Open cabin dashboard + steering wheel (rotates with steering!)
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.28, 0.34), trimGrey);
    dash.position.set(0, 0.58, 0.52);
    chassisGroup.add(dash);

    const swGroup = new THREE.Group();
    swGroup.position.set(0.32, 0.72, 0.30);
    swGroup.rotation.x = 0.42;
    const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.022, 6, 14), seatMat);
    const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.03, 0.02), alloyMat);
    swGroup.add(swRim, swSpoke);
    chassisGroup.add(swGroup);
    this.steeringWheelMesh = swGroup;

    // Bolstered twin sport bucket seats + headrests + orange 4-point harness straps
    const harnessMat = new THREE.MeshStandardMaterial({ color: 0xe35634, roughness: 0.7 });
    for (const sx of [-0.34, 0.34]) {
      const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.48), seatMat);
      seatBase.position.set(sx, 0.28, -0.02);
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.58, 0.12), seatMat);
      seatBack.position.set(sx, 0.58, -0.22);
      seatBack.rotation.x = -0.20;
      seatBack.castShadow = true;
      const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.11), seatMat);
      headrest.position.set(sx, 0.94, -0.28);
      headrest.rotation.x = -0.15;
      chassisGroup.add(seatBase, seatBack, headrest);

      for (const hx of [-0.10, 0.10]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.46, 0.14), harnessMat);
        strap.position.set(sx + hx, 0.60, -0.21);
        strap.rotation.x = -0.20;
        chassisGroup.add(strap);
      }
    }

    // Rear utility dump bed + beveled sides + angled spare wheel carrier
    const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(1.40, 0.14, 1.06), trimGrey);
    bedFloor.position.set(0, 0.36, -0.98);
    bedFloor.castShadow = true;
    bedFloor.receiveShadow = true;
    chassisGroup.add(bedFloor);

    for (const sx of [-0.68, 0.68]) {
      const bedSide = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.34, 1.08), bodyOchre);
      bedSide.position.set(sx, 0.58, -0.98);
      bedSide.castShadow = true;
      chassisGroup.add(bedSide);
    }
    const tailgate = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.34, 0.10), bodyOchre);
    tailgate.position.set(0, 0.58, -1.50);
    tailgate.castShadow = true;
    chassisGroup.add(tailgate);

    const spare = this.createWheelGeometry(0.31, 0.22, 'ssv', true);
    spare.rotation.z = Math.PI / 2;
    spare.rotation.x = 0.32;
    spare.position.set(0, 0.66, -0.94);
    chassisGroup.add(spare);

    // Swept Curved Tubular Steel ROPS Rollcage + Rear X-Braces
    for (const sx of [-0.64, 0.64]) {
      const sideHoops = createTube(
        [
          [sx, 0.64, 0.68],
          [sx, 1.38, 0.38],
          [sx, 1.38, -0.44],
          [sx, 0.66, -0.52],
        ],
        0.036,
        darkCage,
        20,
        7
      );
      const rearBrace = createTube(
        [
          [sx, 1.36, -0.44],
          [sx * 0.92, 0.68, -1.36],
        ],
        0.030,
        darkCage,
        8,
        6
      );
      chassisGroup.add(sideHoops, rearBrace);
    }
    // Roof crossbars + rear diagonal X-brace
    const xBraceA = createTube(
      [
        [-0.62, 1.34, -0.44],
        [0.62, 0.72, -0.50],
      ],
      0.024,
      darkCage,
      6,
      6
    );
    const xBraceB = createTube(
      [
        [0.62, 1.34, -0.44],
        [-0.62, 0.72, -0.50],
      ],
      0.024,
      darkCage,
      6,
      6
    );
    chassisGroup.add(xBraceA, xBraceB);

    // Sculpted Roof Canopy + LED Lightbar
    const roof = new THREE.Mesh(
      extrudeSideProfile(
        [
          [-0.48, 1.38],
          [0.46, 1.38],
          [0.52, 1.44],
          [-0.46, 1.45],
        ],
        1.38,
        0.025,
        0.025,
        1
      ),
      darkCage
    );
    roof.castShadow = true;
    chassisGroup.add(roof);

    const lightBarHousing = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.09), darkCage);
    lightBarHousing.position.set(0, 1.48, 0.44);
    const lightBarLens = new THREE.Mesh(
      new THREE.BoxGeometry(0.84, 0.055, 0.03),
      this.headlightMat
    );
    lightBarLens.position.set(0, 1.48, 0.49);
    chassisGroup.add(lightBarHousing, lightBarLens);

    // Twin rear exhaust tips
    for (const ex of [-0.18, 0.18]) {
      const tip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.042, 0.24, 8),
        alloyMat
      );
      tip.rotation.x = Math.PI / 2;
      tip.position.set(ex, 0.24, -1.52);
      chassisGroup.add(tip);
    }

    // Front headlights + rear brake/reverse lamps
    for (const sx of [-0.46, 0.46]) {
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.09, 0.05),
        this.headlightMat
      );
      lamp.position.set(sx, 0.46, 1.61);
      chassisGroup.add(lamp);
    }
    for (const sx of [-0.52, 0.52]) {
      const brakeLamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.10, 0.05),
        this.brakeLightMat
      );
      brakeLamp.position.set(sx, 0.48, -1.56);
      const revLamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.08, 0.05),
        this.reverseLightMat
      );
      revLamp.position.set(sx * 0.62, 0.48, -1.56);
      chassisGroup.add(brakeLamp, revLamp);
    }
  }

  // =========================================================================
  // 4. HIGH-DETAIL DEEP-DISH WHEELS & LATHE TIRE CARCASS
  // =========================================================================
  private createWheelGeometry(
    radius: number,
    width: number,
    style: 'ute' | 'atv' | 'ssv',
    isLeft: boolean
  ): THREE.Group {
    const g = new THREE.Group();
    const pbr = getPbrTextures();

    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x222528,
      normalMap: pbr.tireRubber.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: pbr.tireRubber.roughnessMap,
      roughness: 0.90,
      flatShading: true,
    });
    const rimColor = style === 'ute' ? 0xd9d2c3 : style === 'ssv' ? 0x2c3238 : 0x3b4046;
    const rimMat = new THREE.MeshStandardMaterial({
      color: rimColor,
      normalMap: pbr.steel.normalMap,
      roughnessMap: pbr.steel.roughnessMap,
      roughness: 0.34,
      metalness: 0.68,
    });
    this.rimMats.push(rimMat);
    const beadlockMat = new THREE.MeshStandardMaterial({
      color: style === 'ssv' ? 0xe3ad32 : style === 'atv' ? 0x626b73 : 0xb8b2a6,
      roughness: 0.32,
      metalness: 0.78,
    });
    const rotorMat = new THREE.MeshStandardMaterial({
      color: 0x8e969e,
      roughness: 0.42,
      metalness: 0.85,
    });

    // Rounded offroad tire profile via LatheGeometry (curved sidewalls + shoulder!)
    // Kept slightly recessed inside physics `radius` so lug tips sit flush at `spec.radius`
    const hw = width * 0.5;
    const innerR = radius * 0.52;
    const midR = radius * 0.77;
    const shoulderR = radius * 0.92;
    const lathePts = [
      new THREE.Vector2(innerR, -hw * 0.86),
      new THREE.Vector2(midR, -hw * 1.01),
      new THREE.Vector2(shoulderR, -hw * 0.90),
      new THREE.Vector2(radius * 0.955, 0),
      new THREE.Vector2(shoulderR, hw * 0.90),
      new THREE.Vector2(midR, hw * 1.01),
      new THREE.Vector2(innerR, hw * 0.86),
    ];
    const tireGeo = new THREE.LatheGeometry(lathePts, 16);
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    g.add(tire);

    // Alternating staggered knobby mud-terrain tread blocks (flush at physics `radius` — never poking through roads!)
    const lugCount = style === 'atv' ? 10 : 12;
    const lugHeight = radius * 0.085;
    const lugLength = radius * 0.14;
    const lugGeo = new THREE.BoxGeometry(width * 0.45, lugHeight, lugLength);
    const lugRadialOffset = radius - lugHeight * 0.5 - 0.008;
    for (let i = 0; i < lugCount; i++) {
      const angle = (i / lugCount) * Math.PI * 2;
      const sideOff = i % 2 === 0 ? hw * 0.42 : -hw * 0.42;
      const lug = new THREE.Mesh(lugGeo, tireMat);
      lug.position.set(
        sideOff,
        Math.cos(angle) * lugRadialOffset,
        Math.sin(angle) * lugRadialOffset
      );
      lug.rotation.x = angle;
      g.add(lug);
    }

    // Outer face sign (+X is left side, -X is right side in vehicle coords)
    const outSign = isLeft ? 1 : -1;

    // Deep-dish rim barrel + beadlock ring + brake rotor
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(innerR * 1.02, innerR * 1.02, width * 0.78, 12),
      rimMat
    );
    barrel.rotation.z = Math.PI / 2;
    g.add(barrel);

    const beadlock = new THREE.Mesh(
      new THREE.TorusGeometry(innerR * 0.98, radius * 0.032, 6, 14),
      beadlockMat
    );
    beadlock.rotation.y = Math.PI / 2;
    beadlock.position.x = outSign * hw * 0.80;
    g.add(beadlock);

    const rotor = new THREE.Mesh(
      new THREE.CylinderGeometry(innerR * 0.72, innerR * 0.72, 0.03, 12),
      rotorMat
    );
    rotor.rotation.z = Math.PI / 2;
    rotor.position.x = -outSign * hw * 0.32;
    g.add(rotor);

    // 5-spoke rim star + center locking hub + 6 lug nuts
    for (let s = 0; s < 5; s++) {
      const a = (s / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, innerR * 1.0, radius * 0.11),
        rimMat
      );
      spoke.position.set(
        outSign * hw * 0.56,
        Math.cos(a) * innerR * 0.44,
        Math.sin(a) * innerR * 0.44
      );
      spoke.rotation.x = a;
      g.add(spoke);
    }

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.16, radius * 0.18, width * 0.65, 8),
      beadlockMat
    );
    hub.rotation.z = Math.PI / 2;
    hub.position.x = outSign * hw * 0.42;
    g.add(hub);

    return g;
  }

  // =========================================================================
  // 5. DETAILED DELIVERY CARGO LOADS (Wooden Crate + Tarp + Ratchet Straps)
  // =========================================================================
  private buildCargoVisual(style: 'ute' | 'atv' | 'ssv'): THREE.Group {
    const pbr = getPbrTextures();
    const g = new THREE.Group();
    const crateMat = new THREE.MeshStandardMaterial({
      color: 0xd09a52,
      map: pbr.timber.map,
      normalMap: pbr.timber.normalMap,
      roughnessMap: pbr.timber.roughnessMap,
      roughness: 0.86,
      flatShading: true,
    });
    const tarpMat = new THREE.MeshStandardMaterial({
      color: 0x3b6c8c,
      roughness: 0.72,
      flatShading: true,
    });
    const strapMat = new THREE.MeshStandardMaterial({
      color: 0xe65c32,
      roughness: 0.58,
    });

    if (style === 'atv') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.30, 0.44), crateMat);
      box.position.set(0, 0.80, -0.74);
      box.castShadow = true;
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.68, 8), tarpMat);
      roll.rotation.z = Math.PI / 2;
      roll.position.set(0, 0.78, 0.74);
      roll.castShadow = true;
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.79, 0.05, 0.08), strapMat);
      strap.position.set(0, 0.96, -0.74);
      g.add(box, roll, strap);
    } else if (style === 'ssv') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.44, 0.74), crateMat);
      box.position.set(0, 0.68, -1.0);
      box.castShadow = true;
      const strapA = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.06, 0.09), strapMat);
      strapA.position.set(0, 0.91, -0.84);
      const strapB = strapA.clone();
      strapB.position.z = -1.16;
      g.add(box, strapA, strapB);
    } else {
      const bigCrate = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.66, 1.12), crateMat);
      bigCrate.position.set(0, 0.76, -1.66);
      bigCrate.castShadow = true;
      const sideBundle = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.38, 0.56), tarpMat);
      sideBundle.position.set(-0.32, 1.24, -1.66);
      sideBundle.castShadow = true;
      const strapA = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.07, 0.11), strapMat);
      strapA.position.set(0, 1.10, -1.42);
      const strapB = strapA.clone();
      strapB.position.z = -1.90;
      g.add(bigCrate, sideBundle, strapA, strapB);
    }
    return g;
  }

  public setCargoVisible(visible: boolean): void {
    this.cargoGroup.visible = visible;
  }

  private buildHeadlightBeams(chassisGroup: THREE.Group, style: 'ute' | 'atv' | 'ssv'): void {
    const beamPos =
      style === 'atv'
        ? [new THREE.Vector3(0, 0.72, 0.92)]
        : style === 'ssv'
          ? [new THREE.Vector3(-0.56, 0.72, 1.38), new THREE.Vector3(0.56, 0.72, 1.38)]
          : [new THREE.Vector3(-0.66, 0.76, 2.38), new THREE.Vector3(0.66, 0.76, 2.38)];

    const coneGeo = new THREE.ConeGeometry(2.1, 12.0, 14, 1, true);
    coneGeo.translate(0, -6.0, 0);
    coneGeo.rotateX(-Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xffe8b5,
      transparent: true,
      opacity: 0.055,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    for (const p of beamPos) {
      const spot = new THREE.SpotLight(0xffe1a0, style === 'atv' ? 18 : 14, 34, Math.PI / 5.5, 0.65, 1.35);
      spot.position.copy(p);
      const target = new THREE.Object3D();
      target.position.set(p.x, Math.max(-0.5, p.y - 1.1), p.z + 14);
      chassisGroup.add(spot, target);
      spot.target = target;
      this.headlightBeams.push(spot);

      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.copy(p);
      cone.rotation.x = 0.09;
      chassisGroup.add(cone);
      this.lightCones.push(cone);
    }
  }

  private buildContactAoPlane(config: VehicleConfig): THREE.Mesh {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(6, 8, 10, 0.78)');
    grad.addColorStop(0.52, 'rgba(6, 8, 10, 0.44)');
    grad.addColorStop(1.0, 'rgba(6, 8, 10, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(c);
    const he = config.chassisHalfExtents;
    const geo = new THREE.PlaneGeometry(he.x * 2.65, he.z * 2.38);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, -0.35, 0);
    return mesh;
  }

  /** Crisp individual contact shadow patches directly underneath each rubber tire */
  private buildWheelContactShadows(config: VehicleConfig): void {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
    grad.addColorStop(0.0, 'rgba(4, 5, 7, 0.88)');
    grad.addColorStop(0.45, 'rgba(4, 5, 7, 0.52)');
    grad.addColorStop(1.0, 'rgba(4, 5, 7, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    const tex = new THREE.CanvasTexture(c);

    for (let i = 0; i < config.wheels.length; i++) {
      const spec = config.wheels[i];
      const geo = new THREE.PlaneGeometry(spec.width * 1.95, spec.radius * 1.85);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const patch = new THREE.Mesh(geo, mat);
      patch.position.set(spec.localPos.x, -0.3, spec.localPos.z);
      this.root.add(patch);
      this.wheelContactShadows.push(patch);
    }
  }

  public applyCustomisation(paintHex: number, rimHex: number): void {
    if (this.bodyPaintMat) {
      this.bodyPaintMat.color.setHex(paintHex);
    }
    for (const mat of this.rimMats) {
      mat.color.setHex(rimHex);
    }
  }

  public syncFromPhysics(physics: VehiclePhysics): void {
    this.root.position.copy(physics.position);
    this.root.quaternion.copy(physics.quaternion);

    const tel = physics.telemetry;
    this.headlightMat.emissiveIntensity = tel.headlightsOn ? 1.85 : 0.05;
    for (const spot of this.headlightBeams) {
      spot.visible = tel.headlightsOn;
    }
    for (const cone of this.lightCones) {
      cone.visible = tel.headlightsOn;
    }
    this.brakeLightMat.emissiveIntensity =
      tel.brake > 0.1 || tel.handbrake ? 2.15 : 0.18;
    this.reverseLightMat.emissiveIntensity = tel.gear === -1 ? 1.7 : 0.0;

    // Tuck contact AO shadow cleanly right below the four tire bottoms
    let avgHubBottom = 0;
    let groundedCount = 0;
    for (let i = 0; i < this.config.wheels.length; i++) {
      const spec = this.config.wheels[i];
      const wTel = tel.wheels[i];
      avgHubBottom += spec.localPos.y - wTel.suspensionLength - spec.radius;
      if (wTel.grounded) groundedCount++;
    }
    avgHubBottom /= Math.max(1, this.config.wheels.length);
    this.contactAoMesh.position.y = avgHubBottom + 0.032;
    (this.contactAoMesh.material as THREE.MeshBasicMaterial).opacity =
      groundedCount > 0 ? 0.85 : Math.max(0.18, 0.55);

    if (this.handlebarPivot) {
      this.handlebarPivot.rotation.y = tel.wheels[0].steerAngle * 0.85;
    }
    if (this.steeringWheelMesh) {
      this.steeringWheelMesh.rotation.z = tel.steer * 1.4;
    }

    for (let i = 0; i < this.config.wheels.length; i++) {
      const spec = this.config.wheels[i];
      const wTel = tel.wheels[i];
      const pivot = this.wheelPivots[i];
      const wheelMesh = this.wheelMeshes[i];

      const hubPos = new THREE.Vector3(
        spec.localPos.x,
        spec.localPos.y - wTel.suspensionLength,
        spec.localPos.z
      );
      pivot.position.copy(hubPos);
      pivot.rotation.y = wTel.steerAngle;
      wheelMesh.rotation.x = physics.getWheelSpinAngle(i);

      // Update crisp per-wheel contact shadow directly beneath the rubber tire
      const patch = this.wheelContactShadows[i];
      if (patch) {
        patch.position.set(
          spec.localPos.x,
          hubPos.y - spec.radius + 0.022,
          spec.localPos.z
        );
        patch.rotation.y = wTel.steerAngle;
        (patch.material as THREE.MeshBasicMaterial).opacity = wTel.grounded ? 0.92 : 0.14;
      }

      // Animate live articulated suspension control arm & coilover shock!
      const rig = this.suspRigs[i];
      if (rig) {
        const inwardSign = spec.isLeft ? -1 : 1;
        const knucklePoint = hubPos.clone();
        knucklePoint.x += inwardSign * 0.14;
        positionLinkBetween(rig.armMesh, rig.armAnchorLocal, knucklePoint);
        positionLinkBetween(rig.shockMesh, rig.shockTopLocal, knucklePoint);
        positionLinkBetween(rig.springMesh, rig.shockTopLocal, knucklePoint);
      }
    }
  }
}
