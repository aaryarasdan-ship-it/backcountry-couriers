import './style.css';
import * as THREE from 'three';
import { ClientLocation, VehicleConfig } from './types';
import { TerrainSystem } from './world/terrain';
import { ObstacleSystem } from './world/obstacles';
import { buildScenery } from './world/scenery';
import {
  CLIENT_LOCATIONS,
  HQ_SPAWN_POS,
  HQ_SPAWN_YAW,
  HQ_ZONES,
} from './world/mapData';
import { createVehiclePresets } from './physics/vehicleConfig';
import { VehiclePhysics } from './physics/vehiclePhysics';
import { InputController } from './physics/input';
import { VehicleMesh } from './visual/vehicleMesh';
import { CameraController } from './visual/cameraController';
import { ParticleSystem } from './visual/particles';
import { EngineAudio } from './visual/audio';
import { buildSkyAndPbrEnvironment } from './visual/environment';
import { createPostProcess } from './visual/postProcess';
import { CompanyManager } from './game/economy';
import { GameHud } from './ui/hud';
import { Minimap } from './ui/minimap';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

// 1. Renderer configured for crisp, warm art-of-rally stylized visuals
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;

// 2. Scene, Upgraded Golden-Hour Sky Dome + PMREM IBL Environment
const scene = new THREE.Scene();
const skyDome = buildSkyAndPbrEnvironment(renderer, scene);
const terrain = new TerrainSystem();
scene.add(terrain.mesh);

const obstacles = new ObstacleSystem(terrain);
scene.add(obstacles.group);

const scenery = buildScenery(scene, terrain, obstacles);

// 3. Company Economy & Vehicle Progression (Starts ONLY with the Quad ATV!)
const vehiclePresets = createVehiclePresets();
const company = new CompanyManager(CLIENT_LOCATIONS, vehiclePresets);

let activeConfig = company.getActiveVehicleConfig();
let vehiclePhysics = new VehiclePhysics(activeConfig);
vehiclePhysics.resetAt(HQ_SPAWN_POS, HQ_SPAWN_YAW);

let vehicleMesh = new VehicleMesh(activeConfig);
const initCustom = company.getCustomisation(activeConfig.id);
vehicleMesh.applyCustomisation(initCustom.paintColor, initCustom.rimColor);
scene.add(vehicleMesh.root);

// 4. Camera, Post-Processing Bloom, Particles & Multi-Layer Audio
const cameraController = new CameraController(canvas);
cameraController.recenterBehind(vehiclePhysics.quaternion);

const postProcess = createPostProcess(renderer, scene, cameraController.camera, [skyDome]);

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  postProcess.setSize(window.innerWidth, window.innerHeight);
});

const particles = new ParticleSystem();
scene.add(particles.mesh);

const audio = new EngineAudio();

function getActiveClient(): ClientLocation | null {
  if (!company.activeDelivery) return null;
  return (
    CLIENT_LOCATIONS.find((c) => c.id === company.activeDelivery!.clientId) ??
    null
  );
}

function syncDeliveryVisuals(): void {
  const client = getActiveClient();
  scenery.setActiveDropoff(client ? client.dropoffPos : null);
  vehicleMesh.setCargoVisible(Boolean(client));
  vehiclePhysics.cargoMassKg = company.activeDelivery
    ? company.activeDelivery.cargoWeightKg
    : 0;
}

function swapVehicleTo(vehicleId: string, spawnAtGarage = false): void {
  const target = vehiclePresets.find((v) => v.id === vehicleId);
  if (!target) return;

  const prevPos = spawnAtGarage
    ? new THREE.Vector3(HQ_ZONES.garagePad.x, HQ_ZONES.garagePad.y + 1.0, HQ_ZONES.garagePad.z)
    : vehiclePhysics.position.clone();
  const prevFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(vehiclePhysics.quaternion);
  const prevYaw = spawnAtGarage ? Math.PI : Math.atan2(prevFwd.x, prevFwd.z);

  scene.remove(vehicleMesh.root);

  activeConfig = target;
  company.applyUpgradesToConfig(activeConfig);

  vehiclePhysics = new VehiclePhysics(activeConfig);
  const groundH = terrain.sample(prevPos.x, prevPos.z).height;
  vehiclePhysics.resetAt(
    new THREE.Vector3(prevPos.x, groundH + 0.95, prevPos.z),
    prevYaw
  );

  vehicleMesh = new VehicleMesh(activeConfig);
  const custom = company.getCustomisation(activeConfig.id);
  vehicleMesh.applyCustomisation(custom.paintColor, custom.rimColor);
  scene.add(vehicleMesh.root);

  hud.setActiveVehicle(activeConfig);
  syncDeliveryVisuals();
}

function isInsideBay(pad: THREE.Vector3, radius: number): boolean {
  return Math.hypot(vehiclePhysics.position.x - pad.x, vehiclePhysics.position.z - pad.z) < radius;
}

function isParkedInDepot(): boolean {
  return isInsideBay(HQ_ZONES.depotPad, HQ_ZONES.depotRadius) && vehiclePhysics.telemetry.speedKmh < 12;
}

function isParkedInGarage(): boolean {
  return isInsideBay(HQ_ZONES.garagePad, HQ_ZONES.garageRadius) && vehiclePhysics.telemetry.speedKmh < 12;
}

function returnToHq(): void {
  vehiclePhysics.resetAt(HQ_SPAWN_POS, HQ_SPAWN_YAW);
  cameraController.recenterBehind(vehiclePhysics.quaternion);
  hud.showToast('Returned to Backcountry Couriers HQ');
}

function openDepot(): void {
  if (!isInsideBay(HQ_ZONES.depotPad, HQ_ZONES.depotRadius)) {
    hud.showToast('Drive into the green DELIVERY DEPOT bay at HQ to pick up orders!');
    return;
  }
  if (vehiclePhysics.telemetry.speedKmh >= 12) {
    hud.showToast('Slow down and park inside the Delivery Depot bay first!');
    return;
  }
  hud.openDepotModal(
    company.availableContracts,
    company.activeDelivery,
    activeConfig
  );
}

function openGarage(): void {
  if (!isInsideBay(HQ_ZONES.garagePad, HQ_ZONES.garageRadius)) {
    hud.showToast('Drive into the amber GARAGE bay at HQ to open Shop & Customisation!');
    return;
  }
  if (vehiclePhysics.telemetry.speedKmh >= 12) {
    hud.showToast('Slow down and park inside the Garage bay first!');
    return;
  }
  hud.openGarageHubModal(company.state, activeConfig);
}

function openShop(): void {
  hud.openShopModal(company.state, vehiclePresets);
}

function openCustomise(): void {
  hud.openCustomiseModal(
    company.state,
    activeConfig,
    company.getCustomisation(activeConfig.id)
  );
}

function handleTuningChange(key: keyof VehicleConfig['tuning'], value: number): void {
  for (const preset of vehiclePresets) {
    preset.tuning[key] = value;
  }
}

// 5. Input Controller, HUD & Topographic Map
const input = new InputController({
  onCycleDriveMode: () => vehiclePhysics.cycleDriveMode(),
  onToggleDiffLock: () => vehiclePhysics.toggleDiffLock(),
  onShiftUp: () => vehiclePhysics.shiftUp(),
  onShiftDown: () => vehiclePhysics.shiftDown(),
  onToggleAutoTransmission: () => vehiclePhysics.toggleAutoTransmission(),
  onRecoverVehicle: () => vehiclePhysics.recoverInPlace(terrain),
  onReturnToHq: returnToHq,
  onOpenDepot: () => {
    if (hud.isModalOpen) hud.closeModal();
    else openDepot();
  },
  onOpenGarage: () => {
    if (hud.isModalOpen) hud.closeModal();
    else openGarage();
  },
  onCycleCameraPreset: () => cameraController.cyclePreset(),
  onRecenterCamera: () => cameraController.recenterBehind(vehiclePhysics.quaternion),
  onToggleAudioMute: () => audio.toggleMute(),
  onToggleHeadlights: () => vehiclePhysics.toggleHeadlights(),
  onToggleMap: () => hud.toggleMapModal(),
});

const hud = new GameHud(hudRoot, activeConfig, {
  onCycleDriveMode: () => vehiclePhysics.cycleDriveMode(),
  onToggleDiffLock: () => vehiclePhysics.toggleDiffLock(),
  onToggleAutoTrans: () => vehiclePhysics.toggleAutoTransmission(),
  onRecover: () => vehiclePhysics.recoverInPlace(terrain),
  onReturnToHq: returnToHq,
  onCycleCamera: () => cameraController.cyclePreset(),
  onRecenterCamera: () => cameraController.recenterBehind(vehiclePhysics.quaternion),
  onToggleAutoFollow: (enabled) => {
    cameraController.autoFollowBehind = enabled;
  },
  onToggleMute: () => audio.toggleMute(),
  onToggleHeadlights: () => vehiclePhysics.toggleHeadlights(),
  onToggleHandbrake: () => input.toggleHandbrake(),
  onTuningChange: handleTuningChange,
  onAcceptContract: (contractId) => {
    const res = company.acceptContract(contractId);
    hud.showToast(res.message);
    if (res.ok) {
      syncDeliveryVisuals();
      hud.closeModal();
    }
  },
  onRefreshContracts: () => {
    company.refreshContracts();
    openDepot();
  },
  onCancelDelivery: () => {
    company.cancelActiveDelivery();
    syncDeliveryVisuals();
    hud.showToast('Delivery cancelled.');
  },
  onSelectOwnedVehicle: (vehicleId) => {
    if (company.activeDelivery) {
      hud.showToast('Finish or cancel your active delivery before switching rigs.');
      return;
    }
    if (company.setActiveVehicleId(vehicleId)) {
      swapVehicleTo(vehicleId, true);
      hud.closeModal();
      hud.showToast(`Switched to ${activeConfig.name}`);
    }
  },
  onBuyVehicle: (vehicleId) => {
    const target = vehiclePresets.find((v) => v.id === vehicleId);
    if (!target) return;
    const res = company.buyVehicle(target);
    hud.showToast(res.message);
    if (res.ok) {
      swapVehicleTo(target.id, true);
      openShop();
    }
  },
  onOpenGarageHub: () => hud.openGarageHubModal(company.state, activeConfig),
  onOpenShop: openShop,
  onOpenCustomise: openCustomise,
  onBuyUpgrade: (slot) => {
    const res = company.buyUpgrade(activeConfig.id, slot);
    hud.showToast(res.message);
    if (res.ok) {
      hud.setActiveVehicle(activeConfig);
      openCustomise();
    }
  },
  onSelectPaint: (hex) => {
    company.setPaintColor(activeConfig.id, hex);
    const custom = company.getCustomisation(activeConfig.id);
    vehicleMesh.applyCustomisation(custom.paintColor, custom.rimColor);
    openCustomise();
  },
  onSelectRimColor: (hex) => {
    company.setRimColor(activeConfig.id, hex);
    const custom = company.getCustomisation(activeConfig.id);
    vehicleMesh.applyCustomisation(custom.paintColor, custom.rimColor);
    openCustomise();
  },
  onRefuel: () => {
    vehiclePhysics.fuelPct = 100;
    hud.showToast('Fuel tank topped up to 100%!');
  },
  onResetSave: () => {
    company.resetSave();
    swapVehicleTo('atv', false);
    vehiclePhysics.resetAt(HQ_SPAWN_POS, HQ_SPAWN_YAW);
    cameraController.recenterBehind(vehiclePhysics.quaternion);
    hud.closeModal();
    hud.showToast('Company save reset — starting fresh with Quad ATV!');
  },
});

hud.bindHqButtons(openDepot, openGarage);
const minimap = new Minimap(hud.minimapCanvas, hud.fullMapCanvas, terrain);

hud.showToast('1.8km NZ Backcountry live! Park in Depot (right) or Garage (left) · Tab for Map.');

// 6. Fixed 120Hz Physics Loop + Solid Trunk Collisions + Post-Processed Render Loop
const FIXED_DT = 1 / 120;
let accumulator = 0;
let lastTime = performance.now();
let elapsed = 0;

function checkWorldTriggers(dt: number): void {
  const px = vehiclePhysics.position.x;
  const pz = vehiclePhysics.position.z;

  const inDepotBay = isInsideBay(HQ_ZONES.depotPad, HQ_ZONES.depotRadius);
  const inGarageBay = isInsideBay(HQ_ZONES.garagePad, HQ_ZONES.garageRadius);
  const inFuel = isInsideBay(HQ_ZONES.fuelPad, HQ_ZONES.fuelRadius);
  const parkedDepot = isParkedInDepot();
  const parkedGarage = isParkedInGarage();

  if (inFuel && vehiclePhysics.fuelPct < 99.8) {
    vehiclePhysics.fuelPct = Math.min(100, vehiclePhysics.fuelPct + dt * 35);
    hud.setZonePrompt('Refueling at HQ Pump...', false, false);
  } else if (parkedDepot) {
    hud.setZonePrompt('Parked in Delivery Depot — Press O to open Orders', true, false);
  } else if (inDepotBay) {
    hud.setZonePrompt('Delivery Depot — Stop to open Orders', false, false);
  } else if (parkedGarage) {
    hud.setZonePrompt('Parked in Garage Bay — Press B for Shop & Customisation', false, true);
  } else if (inGarageBay) {
    hud.setZonePrompt('Garage Bay — Stop to open Garage', false, false);
  } else {
    hud.setZonePrompt(null, false, false);
  }

  const client = getActiveClient();
  if (client) {
    const dist = Math.hypot(px - client.dropoffPos.x, pz - client.dropoffPos.z);
    hud.updateCompanyHud(company.state, company.activeDelivery, dist);

    if (dist < 6.4 && vehiclePhysics.telemetry.speedKmh < 22) {
      const finished = company.completeActiveDelivery();
      if (finished) {
        syncDeliveryVisuals();
        hud.showToast(
          `Delivered to ${finished.clientName}! Earned +$${finished.payout.toLocaleString()}`
        );
      }
    }
  } else {
    hud.updateCompanyHud(company.state, null, null);
  }
}

// Neutral parked controls while a modal menu is open (keeps auto-clutch & parking brake clean!)
const MODAL_PARKED_CONTROLS = {
  throttle: 0,
  brake: 0,
  steerTarget: 0,
  handbrake: true,
};

function animate(now: number): void {
  requestAnimationFrame(animate);

  const frameDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  elapsed += frameDt;

  if (!hud.isModalOpen) {
    input.update(frameDt);
  } else {
    input.state.throttle = 0;
    input.state.brake = 0;
    input.state.steerTarget = 0;
  }

  const stepControls = hud.isModalOpen ? MODAL_PARKED_CONTROLS : input.state;
  const nearbyTrunks = scenery.queryNearbyTrunks(
    vehiclePhysics.position.x,
    vehiclePhysics.position.z,
    6.0
  );

  accumulator += frameDt;
  let substeps = 0;
  let peakImpact = 0;
  while (accumulator >= FIXED_DT && substeps < 8) {
    vehiclePhysics.step(FIXED_DT, stepControls, terrain, obstacles, nearbyTrunks);
    if (vehiclePhysics.lastImpactIntensity > peakImpact) {
      peakImpact = vehiclePhysics.lastImpactIntensity;
    }
    accumulator -= FIXED_DT;
    substeps++;
  }
  if (peakImpact > 0.08) {
    audio.playImpact(peakImpact);
  }

  terrain.flushDeformations(frameDt);
  vehicleMesh.syncFromPhysics(vehiclePhysics);
  cameraController.update(
    frameDt,
    vehiclePhysics.position,
    vehiclePhysics.velocity,
    vehiclePhysics.quaternion,
    terrain
  );
  scenery.update(
    elapsed,
    frameDt,
    vehiclePhysics.position,
    cameraController.camera.position
  );
  skyDome.position.copy(vehiclePhysics.position);
  particles.update(frameDt, vehiclePhysics);
  audio.update(vehiclePhysics.telemetry, activeConfig);
  hud.update(vehiclePhysics.telemetry, cameraController.presetName, audio.muted);
  checkWorldTriggers(frameDt);

  const activeClient = getActiveClient();
  minimap.render(vehiclePhysics.position, vehiclePhysics.quaternion, activeClient, elapsed);
  if (hud.isMapOpen) {
    minimap.renderFullMap(vehiclePhysics.position, vehiclePhysics.quaternion, activeClient, elapsed);
  }

  postProcess.render();
}

requestAnimationFrame(animate);
