import {
  CompanyState,
  DeliveryContract,
  VehicleConfig,
  VehicleCustomisation,
  VehicleTelemetry,
  VehicleUpgrades,
} from '../types';
import {
  CARGO_UPGRADES,
  ENGINE_UPGRADES,
  PAINT_SWATCHES,
  RIM_SWATCHES,
  SUSPENSION_UPGRADES,
  TIRE_UPGRADES,
  UpgradeTierDef,
} from '../game/economy';
import { SURFACES } from '../world/surfaces';

export interface HudActions {
  onCycleDriveMode: () => void;
  onToggleDiffLock: () => void;
  onToggleAutoTrans: () => void;
  onRecover: () => void;
  onReturnToHq: () => void;
  onCycleCamera: () => void;
  onRecenterCamera: () => void;
  onToggleAutoFollow: (enabled: boolean) => void;
  onToggleMute: () => void;
  onToggleHeadlights: () => void;
  onToggleHandbrake: () => void;
  onTuningChange: (key: keyof VehicleConfig['tuning'], value: number) => void;
  onAcceptContract: (contractId: string) => void;
  onRefreshContracts: () => void;
  onCancelDelivery: () => void;
  onSelectOwnedVehicle: (vehicleId: string) => void;
  onBuyVehicle: (vehicleId: string) => void;
  onOpenGarageHub: () => void;
  onOpenShop: () => void;
  onOpenCustomise: () => void;
  onBuyUpgrade: (slot: keyof VehicleUpgrades) => void;
  onSelectPaint: (hex: number) => void;
  onSelectRimColor: (hex: number) => void;
  onRefuel: () => void;
  onResetSave: () => void;
}

function buildDialTicks(
  maxVal: number,
  majorStep: number,
  minorSubdivisions: number,
  redlineFrom?: number,
  labelDivisor = 1
): string {
  const startDeg = -132;
  const sweepDeg = 264;
  const cx = 70;
  const cy = 70;
  const totalSteps = (maxVal / majorStep) * minorSubdivisions;
  let out = '';

  for (let i = 0; i <= totalSteps; i++) {
    const frac = i / totalSteps;
    const val = frac * maxVal;
    const deg = startDeg + frac * sweepDeg;
    const rad = ((deg - 90) * Math.PI) / 180;
    const isMajor = i % minorSubdivisions === 0;
    const isRed = redlineFrom !== undefined && val >= redlineFrom;

    const rOuter = 57;
    const rInner = isMajor ? 47 : 52;
    const x1 = cx + Math.cos(rad) * rInner;
    const y1 = cy + Math.sin(rad) * rInner;
    const x2 = cx + Math.cos(rad) * rOuter;
    const y2 = cy + Math.sin(rad) * rOuter;

    const stroke = isRed ? '#e85b3a' : isMajor ? '#f0e7d2' : '#7b847d';
    const width = isMajor ? 2.2 : 1.05;
    out += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;

    if (isMajor) {
      const rLbl = 37.5;
      const lx = cx + Math.cos(rad) * rLbl;
      const ly = cy + Math.sin(rad) * rLbl + 3.5;
      const lbl = Math.round(val / labelDivisor).toString();
      out += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" fill="${isRed ? '#ff7c5f' : '#e4dcc8'}" font-size="9.5" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${lbl}</text>`;
    }
  }
  return out;
}

export class GameHud {
  public readonly minimapCanvas: HTMLCanvasElement;
  public readonly fullMapCanvas: HTMLCanvasElement;

  private readonly rpmTicksGroupEl: SVGGElement;
  private readonly rpmNeedleEl: SVGGElement;
  private readonly speedNeedleEl: SVGGElement;
  private readonly gearEl: HTMLElement;
  private readonly speedDigitalEl: HTMLElement;
  private readonly odoEl: HTMLElement;
  private readonly fuelFillEl: HTMLElement;
  private readonly fuelTitleEl: HTMLElement;
  private readonly boostFillEl: HTMLElement;
  private readonly boostTitleEl: HTMLElement;
  private readonly driveBtn: HTMLButtonElement;
  private readonly diffBtn: HTMLButtonElement;
  private readonly transBtn: HTMLButtonElement;
  private readonly lightsBtn: HTMLButtonElement;
  private readonly handbrakeLampEl: HTMLElement;
  private readonly hazardLampEl: HTMLElement;
  private readonly camLabelEl: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;

  // 4x4 Pitch/Roll bubble inclinometer visuals
  private readonly incPitchEl: HTMLElement;
  private readonly incRollEl: HTMLElement;
  private readonly incPitchLine: SVGLineElement;
  private readonly incRollLine: SVGLineElement;

  // Collapsible wheel telemetry drawer
  private readonly telemetryPanelEl: HTMLElement;
  private readonly telemToggleBtn: HTMLButtonElement;

  // Full Map overlay modal
  private readonly fullMapOverlayEl: HTMLElement;

  // Main game economy & delivery UI elements
  private readonly cashEl: HTMLElement;
  private readonly deliveredEl: HTMLElement;
  private readonly activeRigEl: HTMLElement;
  private readonly depotBtn: HTMLButtonElement;
  private readonly garageBtn: HTMLButtonElement;
  private readonly deliveryBannerEl: HTMLElement;
  private readonly deliveryDestEl: HTMLElement;
  private readonly deliveryMetaEl: HTMLElement;
  private readonly deliveryDistEl: HTMLElement;
  private readonly zonePromptEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly modalOverlayEl: HTMLElement;
  private readonly modalTitleEl: HTMLElement;
  private readonly modalBodyEl: HTMLElement;

  private activeMaxRpmDisplay = 8000;
  private activeProfile: VehicleConfig['engineSoundProfile'] = 'atv_single';
  private toastTimeout: number | null = null;
  private openModalKind: 'none' | 'depot' | 'garage' | 'map' = 'none';
  private readonly actions: HudActions;

  private readonly wheelCards: Array<{
    surfEl: HTMLElement;
    slipEl: HTMLElement;
    sinkEl: HTMLElement;
    suspFillEl: HTMLElement;
    gripFillEl: HTMLElement;
    cardEl: HTMLElement;
  }> = [];

  constructor(
    root: HTMLElement,
    initialConfig: VehicleConfig,
    actions: HudActions
  ) {
    this.actions = actions;
    this.activeMaxRpmDisplay = initialConfig.maxRpmDisplay;
    this.activeProfile = initialConfig.engineSoundProfile;

    const rpmTicks = buildDialTicks(
      initialConfig.maxRpmDisplay,
      1000,
      4,
      initialConfig.redlineRpm * 0.87,
      1000
    );
    const speedTicks = buildDialTicks(120, 20, 2, undefined, 1);

    root.innerHTML = `
      <div class="hud-top-left">
        <div class="brand-card">
          <div class="brand-row">
            <div class="brand-title">BACKCOUNTRY COURIERS</div>
            <div class="cash-pill" id="hud-cash">$250</div>
          </div>
          <div class="brand-sub">
            <span id="hud-rig">${initialConfig.shortName} (${initialConfig.maxCargoKg} kg max)</span>
            <span class="dot">·</span>
            <span id="hud-delivered">0 deliveries</span>
          </div>
        </div>

        <div class="hq-actions">
          <button class="hq-btn depot" id="btn-open-depot">Depot <kbd>O</kbd></button>
          <button class="hq-btn garage" id="btn-open-garage">Garage <kbd>B</kbd></button>
          <button class="hq-btn" id="btn-return-hq" title="Tow back to HQ yard (T)">HQ <kbd>T</kbd></button>
          <button class="hq-btn" id="btn-open-map" title="Open Full Trail Map (Tab)">Map <kbd>Tab</kbd></button>
        </div>

        <div class="cam-hint">
          <span id="cam-label">Art of Rally Diorama</span>
          <span class="dot">·</span>
          <span>Drag 360° · Scroll Zoom · <kbd>C</kbd> Cam</span>
        </div>
      </div>

      <div class="hud-top-center">
        <div class="delivery-banner hidden" id="delivery-banner">
          <div class="del-left">
            <div class="del-tag">ACTIVE DISPATCH</div>
            <div class="del-dest" id="del-dest">Fern Creek Station</div>
            <div class="del-meta" id="del-meta">Groceries · 45 kg · +$340</div>
          </div>
          <div class="del-right">
            <div class="del-dist" id="del-dist">180 m</div>
            <button class="del-cancel" id="btn-cancel-del">Cancel</button>
          </div>
        </div>
        <div class="zone-prompt hidden" id="zone-prompt"></div>
        <div class="toast hidden" id="hud-toast"></div>
      </div>

      <div class="hud-top-right">
        <div class="top-actions">
          <button class="pill-btn" id="btn-recover" title="Upright vehicle (R)">Recover <kbd>R</kbd></button>
          <button class="pill-btn" id="btn-cam" title="Cycle camera preset (C)">Cam <kbd>C</kbd></button>
          <button class="pill-btn" id="btn-mute" title="Toggle engine audio (M)">Sound ON</button>
          <button class="pill-btn accent" id="btn-tuning">Tuning &amp; Keys</button>
        </div>

        <div class="tuning-drawer hidden" id="tuning-drawer">
          <div class="drawer-section">
            <div class="drawer-title">LIVE PHYSICS TUNING</div>
            ${this.sliderRow('tune-grip', 'Tire Grip', initialConfig.tuning.gripMultiplier, 0.5, 1.6, 0.05)}
            ${this.sliderRow('tune-mud', 'Mud Softness', initialConfig.tuning.mudSoftness, 0.2, 1.8, 0.05)}
            ${this.sliderRow('tune-susp', 'Suspension Stiffness', initialConfig.tuning.suspensionStiffness, 0.6, 1.6, 0.05)}
            ${this.sliderRow('tune-damp', 'Shock Damping', initialConfig.tuning.dampingMultiplier, 0.5, 1.8, 0.05)}
            ${this.sliderRow('tune-torque', 'Engine Torque', initialConfig.tuning.engineTorqueMultiplier, 0.6, 1.8, 0.05)}
            <label class="toggle-row">
              <input type="checkbox" id="chk-autofollow" />
              <span>Camera gentle auto-follow behind rig</span>
            </label>
          </div>
          <div class="drawer-section controls-list">
            <div class="drawer-title">CONTROLS</div>
            <div><kbd>W/A/S/D</kbd> Drive &amp; Steer · <kbd>Space</kbd> Park Brake</div>
            <div><kbd>F</kbd> 2H/4H/4L · <kbd>L</kbd> Diff Lock · <kbd>G</kbd> Auto/Man (<kbd>Q/E</kbd>)</div>
            <div><kbd>O</kbd> Depot · <kbd>B</kbd> Garage · <kbd>Tab</kbd> Full Trail Map</div>
            <div><kbd>R</kbd> Upright · <kbd>T</kbd> HQ · <kbd>H</kbd> Lights · <kbd>V</kbd> Recenter</div>
          </div>
        </div>
      </div>

      <!-- Bottom-Left: Rugged 4x4 Pitch/Roll Inclinometer + Collapsible Wheel Telemetry -->
      <div class="hud-bottom-left">
        <div class="inc-cluster">
          <div class="inc-card">
            <div class="inc-hdr">
              <span>PITCH</span>
              <span id="inc-pitch-deg">0°</span>
            </div>
            <svg viewBox="0 0 64 46" class="inc-svg">
              <line x1="6" y1="23" x2="58" y2="23" stroke="rgba(220,210,185,0.22)" stroke-width="1" stroke-dasharray="2 2"/>
              <line x1="32" y1="4" x2="32" y2="42" stroke="rgba(220,210,185,0.16)" stroke-width="1"/>
              <g id="inc-pitch-line" transform="rotate(0 32 23)">
                <rect x="16" y="18" width="32" height="10" rx="3" fill="rgba(232,175,68,0.22)" stroke="#e8af44" stroke-width="1.6"/>
                <circle cx="22" cy="30" r="3.6" fill="#202522" stroke="#e4dcc8" stroke-width="1.3"/>
                <circle cx="42" cy="30" r="3.6" fill="#202522" stroke="#e4dcc8" stroke-width="1.3"/>
                <line x1="12" y1="23" x2="52" y2="23" stroke="#f0d8a8" stroke-width="0.9" opacity="0.5"/>
              </g>
            </svg>
          </div>
          <div class="inc-card">
            <div class="inc-hdr">
              <span>ROLL</span>
              <span id="inc-roll-deg">0°</span>
            </div>
            <svg viewBox="0 0 64 46" class="inc-svg">
              <line x1="6" y1="23" x2="58" y2="23" stroke="rgba(220,210,185,0.22)" stroke-width="1" stroke-dasharray="2 2"/>
              <line x1="32" y1="4" x2="32" y2="42" stroke="rgba(220,210,185,0.16)" stroke-width="1"/>
              <g id="inc-roll-line" transform="rotate(0 32 23)">
                <rect x="19" y="14" width="26" height="14" rx="3" fill="rgba(94,209,138,0.20)" stroke="#5ed18a" stroke-width="1.6"/>
                <rect x="15" y="26" width="5" height="9" rx="1.5" fill="#202522" stroke="#e4dcc8" stroke-width="1.2"/>
                <rect x="44" y="26" width="5" height="9" rx="1.5" fill="#202522" stroke="#e4dcc8" stroke-width="1.2"/>
              </g>
            </svg>
          </div>
          <button class="telem-toggle" id="btn-toggle-telem" title="Show/Hide Per-Wheel Telemetry">TELEM</button>
        </div>

        <div class="telemetry-panel hidden" id="telemetry-panel">
          <div class="wheels-grid">
            ${['FL', 'FR', 'RL', 'RR']
              .map(
                (id, i) => `
              <div class="wheel-card" id="w-card-${i}">
                <div class="w-top">
                  <span class="w-id">${id}</span>
                  <span class="w-surf" id="w-surf-${i}">Tarmac</span>
                </div>
                <div class="w-bars">
                  <div class="bar-group">
                    <span class="bar-lbl">SUS</span>
                    <div class="bar-track"><div class="bar-fill susp" id="w-susp-${i}"></div></div>
                  </div>
                  <div class="bar-group">
                    <span class="bar-lbl">GRP</span>
                    <div class="bar-track"><div class="bar-fill grip" id="w-grip-${i}"></div></div>
                  </div>
                </div>
                <div class="w-meta">
                  <span id="w-slip-${i}">0%</span>
                  <span id="w-sink-${i}">0cm</span>
                </div>
              </div>`
              )
              .join('')}
          </div>
        </div>
      </div>

      <!-- Bottom-Center: Rugged Backcountry 4x4 Cockpit Instrument Cluster -->
      <div class="hud-bottom-center">
        <div class="pz-dashboard">
          <div class="pz-screw tl"></div>
          <div class="pz-screw tr"></div>
          <div class="pz-screw bl"></div>
          <div class="pz-screw br"></div>

          <div class="pz-dial-well">
            <svg class="pz-dial-svg" viewBox="0 0 140 140">
              <circle cx="70" cy="70" r="65" fill="#141816" stroke="#535a50" stroke-width="3.5" />
              <circle cx="70" cy="70" r="60" fill="none" stroke="#2c332d" stroke-width="1.3" />
              <g id="pz-rpm-ticks">${rpmTicks}</g>
              <text x="70" y="96" text-anchor="middle" fill="#a8a493" font-size="7.5" font-weight="700" letter-spacing="1.2">RPM x1000</text>
              <g id="pz-rpm-needle" transform="rotate(-132 70 70)">
                <line x1="70" y1="80" x2="70" y2="20" stroke="#e95c34" stroke-width="2.7" stroke-linecap="round" />
                <circle cx="70" cy="70" r="6.5" fill="#2c312c" stroke="#c8a156" stroke-width="1.6" />
              </g>
            </svg>
            <div class="pz-gear-window" id="pz-gear">1</div>
          </div>

          <div class="pz-center-console">
            <div class="pz-gauge-pair">
              <div class="pz-fuel-box">
                <div class="pz-fuel-labels">
                  <span class="fuel-e">E</span>
                  <span class="fuel-title" id="pz-fuel-title">${initialConfig.engineSoundProfile === 'diesel' ? 'DIESEL' : 'FUEL'}</span>
                  <span class="fuel-f">F</span>
                </div>
                <div class="pz-fuel-track">
                  <div class="pz-fuel-fill" id="pz-fuel-fill"></div>
                </div>
              </div>

              <div class="pz-fuel-box">
                <div class="pz-fuel-labels">
                  <span class="fuel-title" id="pz-boost-title">${initialConfig.engineSoundProfile === 'diesel' ? 'BOOST' : 'LOAD'}</span>
                  <span class="boost-tag" id="pz-boost-val">0%</span>
                </div>
                <div class="pz-fuel-track">
                  <div class="pz-boost-fill" id="pz-boost-fill"></div>
                </div>
              </div>
            </div>

            <div class="pz-switch-row">
              <button class="pz-lamp active-green" id="pz-drive" title="Transfer Case (F)">4H</button>
              <button class="pz-lamp" id="pz-diff" title="Diff Lock (L)">OPEN</button>
              <button class="pz-lamp active-subtle" id="pz-trans" title="Gearbox (G)">AUTO</button>
            </div>

            <div class="pz-switch-row">
              <button class="pz-lamp active-green" id="pz-lights" title="Headlights (H)">LIGHTS</button>
              <button class="pz-lamp" id="pz-handbrake" title="Parking Brake Toggle (Space)">(P)</button>
              <div class="pz-lamp static-lamp" id="pz-hazard">OK</div>
            </div>
          </div>

          <div class="pz-dial-well">
            <svg class="pz-dial-svg" viewBox="0 0 140 140">
              <circle cx="70" cy="70" r="65" fill="#141816" stroke="#535a50" stroke-width="3.5" />
              <circle cx="70" cy="70" r="60" fill="none" stroke="#2c332d" stroke-width="1.3" />
              ${speedTicks}
              <text x="70" y="94" text-anchor="middle" fill="#a8a493" font-size="7.5" font-weight="700" letter-spacing="1.2">KM/H</text>
              <g id="pz-speed-needle" transform="rotate(-132 70 70)">
                <line x1="70" y1="80" x2="70" y2="20" stroke="#e95c34" stroke-width="2.7" stroke-linecap="round" />
                <circle cx="70" cy="70" r="6.5" fill="#2c312c" stroke="#c8a156" stroke-width="1.6" />
              </g>
            </svg>
            <div class="pz-odo-window">
              <span id="pz-speed-digital">0</span>
              <span class="odo-sep">|</span>
              <span id="pz-odo">000.0</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Bottom-Right Topographic Backcountry Minimap (click to expand!) -->
      <div class="hud-bottom-right">
        <div class="minimap-frame" id="minimap-frame" title="Click or press Tab for Full Trail Map">
          <canvas id="minimap-canvas"></canvas>
          <div class="minimap-legend">
            <span><i class="leg-dot hq"></i>HQ</span>
            <span><i class="leg-dot house"></i>16 Sites</span>
            <span><i class="leg-dot dest"></i>Dropoff</span>
          </div>
        </div>
      </div>

      <!-- Full Trail Map Overlay Modal -->
      <div class="modal-overlay hidden" id="fullmap-overlay">
        <div class="fullmap-card">
          <div class="modal-header">
            <h2>Backcountry Topographic Map — 1.8km × 1.8km</h2>
            <button class="modal-close" id="btn-fullmap-close">✕</button>
          </div>
          <div class="fullmap-body">
            <canvas id="fullmap-canvas"></canvas>
            <div class="fullmap-legend">
              <span><i class="leg-line tarmac"></i>Sealed Hwy</span>
              <span><i class="leg-line gravel"></i>Gravel Road</span>
              <span><i class="leg-line dirt"></i>Dirt / Switchback</span>
              <span><i class="leg-line clay"></i>Clay Track</span>
              <span><i class="leg-line river"></i>Rivers &amp; Streams</span>
              <span><i class="leg-dot hq"></i>HQ Depot</span>
              <span><i class="leg-dot dest"></i>Active Delivery</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Modal Overlay for Delivery Depot & Garage/Dealership -->
      <div class="modal-overlay hidden" id="modal-overlay">
        <div class="modal-card">
          <div class="modal-header">
            <h2 id="modal-title">Delivery Depot</h2>
            <button class="modal-close" id="btn-modal-close">✕</button>
          </div>
          <div class="modal-body" id="modal-body"></div>
        </div>
      </div>
    `;

    this.minimapCanvas = root.querySelector('#minimap-canvas') as HTMLCanvasElement;
    this.fullMapCanvas = root.querySelector('#fullmap-canvas') as HTMLCanvasElement;
    this.fullMapOverlayEl = root.querySelector('#fullmap-overlay')!;

    this.rpmTicksGroupEl = root.querySelector('#pz-rpm-ticks') as unknown as SVGGElement;
    this.rpmNeedleEl = root.querySelector('#pz-rpm-needle') as unknown as SVGGElement;
    this.speedNeedleEl = root.querySelector('#pz-speed-needle') as unknown as SVGGElement;
    this.gearEl = root.querySelector('#pz-gear')!;
    this.speedDigitalEl = root.querySelector('#pz-speed-digital')!;
    this.odoEl = root.querySelector('#pz-odo')!;
    this.fuelFillEl = root.querySelector('#pz-fuel-fill')!;
    this.fuelTitleEl = root.querySelector('#pz-fuel-title')!;
    this.boostFillEl = root.querySelector('#pz-boost-fill')!;
    this.boostTitleEl = root.querySelector('#pz-boost-title')!;
    this.driveBtn = root.querySelector('#pz-drive')!;
    this.diffBtn = root.querySelector('#pz-diff')!;
    this.transBtn = root.querySelector('#pz-trans')!;
    this.lightsBtn = root.querySelector('#pz-lights')!;
    this.handbrakeLampEl = root.querySelector('#pz-handbrake')!;
    this.hazardLampEl = root.querySelector('#pz-hazard')!;
    this.camLabelEl = root.querySelector('#cam-label')!;
    this.muteBtn = root.querySelector('#btn-mute')!;

    this.incPitchEl = root.querySelector('#inc-pitch-deg')!;
    this.incRollEl = root.querySelector('#inc-roll-deg')!;
    this.incPitchLine = root.querySelector('#inc-pitch-line') as unknown as SVGLineElement;
    this.incRollLine = root.querySelector('#inc-roll-line') as unknown as SVGLineElement;

    this.telemetryPanelEl = root.querySelector('#telemetry-panel')!;
    this.telemToggleBtn = root.querySelector('#btn-toggle-telem')!;

    this.cashEl = root.querySelector('#hud-cash')!;
    this.deliveredEl = root.querySelector('#hud-delivered')!;
    this.activeRigEl = root.querySelector('#hud-rig')!;
    this.depotBtn = root.querySelector('#btn-open-depot')!;
    this.garageBtn = root.querySelector('#btn-open-garage')!;
    this.deliveryBannerEl = root.querySelector('#delivery-banner')!;
    this.deliveryDestEl = root.querySelector('#del-dest')!;
    this.deliveryMetaEl = root.querySelector('#del-meta')!;
    this.deliveryDistEl = root.querySelector('#del-dist')!;
    this.zonePromptEl = root.querySelector('#zone-prompt')!;
    this.toastEl = root.querySelector('#hud-toast')!;
    this.modalOverlayEl = root.querySelector('#modal-overlay')!;
    this.modalTitleEl = root.querySelector('#modal-title')!;
    this.modalBodyEl = root.querySelector('#modal-body')!;

    for (let i = 0; i < 4; i++) {
      this.wheelCards.push({
        cardEl: root.querySelector(`#w-card-${i}`)!,
        surfEl: root.querySelector(`#w-surf-${i}`)!,
        slipEl: root.querySelector(`#w-slip-${i}`)!,
        sinkEl: root.querySelector(`#w-sink-${i}`)!,
        suspFillEl: root.querySelector(`#w-susp-${i}`)!,
        gripFillEl: root.querySelector(`#w-grip-${i}`)!,
      });
    }

    // Wire buttons
    this.driveBtn.addEventListener('click', actions.onCycleDriveMode);
    this.diffBtn.addEventListener('click', actions.onToggleDiffLock);
    this.transBtn.addEventListener('click', actions.onToggleAutoTrans);
    this.lightsBtn.addEventListener('click', actions.onToggleHeadlights);
    this.handbrakeLampEl.addEventListener('click', actions.onToggleHandbrake);
    this.telemToggleBtn.addEventListener('click', () => {
      const hidden = this.telemetryPanelEl.classList.toggle('hidden');
      this.telemToggleBtn.classList.toggle('active', !hidden);
    });

    root.querySelector('#btn-recover')!.addEventListener('click', actions.onRecover);
    root.querySelector('#btn-return-hq')!.addEventListener('click', actions.onReturnToHq);
    root.querySelector('#btn-cam')!.addEventListener('click', actions.onCycleCamera);
    this.muteBtn.addEventListener('click', actions.onToggleMute);
    root.querySelector('#btn-cancel-del')!.addEventListener('click', actions.onCancelDelivery);

    root.querySelector('#btn-open-map')!.addEventListener('click', () => this.toggleMapModal());
    root.querySelector('#minimap-frame')!.addEventListener('click', () => this.toggleMapModal());
    root.querySelector('#btn-fullmap-close')!.addEventListener('click', () => this.closeModal());
    this.fullMapOverlayEl.addEventListener('click', (e) => {
      if (e.target === this.fullMapOverlayEl) this.closeModal();
    });

    root.querySelector('#btn-modal-close')!.addEventListener('click', () => this.closeModal());
    this.modalOverlayEl.addEventListener('click', (e) => {
      if (e.target === this.modalOverlayEl) this.closeModal();
    });

    const drawer = root.querySelector('#tuning-drawer')!;
    root.querySelector('#btn-tuning')!.addEventListener('click', () => {
      drawer.classList.toggle('hidden');
    });

    this.bindSlider(root, 'tune-grip', (v) => actions.onTuningChange('gripMultiplier', v));
    this.bindSlider(root, 'tune-mud', (v) => actions.onTuningChange('mudSoftness', v));
    this.bindSlider(root, 'tune-susp', (v) => actions.onTuningChange('suspensionStiffness', v));
    this.bindSlider(root, 'tune-damp', (v) => actions.onTuningChange('dampingMultiplier', v));
    this.bindSlider(root, 'tune-torque', (v) => actions.onTuningChange('engineTorqueMultiplier', v));

    const autoFollowChk = root.querySelector('#chk-autofollow') as HTMLInputElement;
    autoFollowChk.addEventListener('change', () => {
      actions.onToggleAutoFollow(autoFollowChk.checked);
    });
  }

  public bindHqButtons(onOpenDepot: () => void, onOpenGarage: () => void): void {
    this.depotBtn.addEventListener('click', onOpenDepot);
    this.garageBtn.addEventListener('click', onOpenGarage);
  }

  public get isModalOpen(): boolean {
    return this.openModalKind !== 'none';
  }

  public get isMapOpen(): boolean {
    return this.openModalKind === 'map';
  }

  public toggleMapModal(): void {
    if (this.openModalKind === 'map') {
      this.closeModal();
    } else {
      this.closeModal();
      this.openModalKind = 'map';
      this.fullMapOverlayEl.classList.remove('hidden');
    }
  }

  public closeModal(): void {
    this.openModalKind = 'none';
    this.modalOverlayEl.classList.add('hidden');
    this.fullMapOverlayEl.classList.add('hidden');
  }

  public showToast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 3400);
  }

  public setZonePrompt(text: string | null, highlightDepot: boolean, highlightGarage: boolean): void {
    this.depotBtn.classList.toggle('pulse', highlightDepot);
    this.garageBtn.classList.toggle('pulse', highlightGarage);
    if (!text) {
      this.zonePromptEl.classList.add('hidden');
    } else {
      this.zonePromptEl.textContent = text;
      this.zonePromptEl.classList.remove('hidden');
    }
  }

  public openDepotModal(
    contracts: DeliveryContract[],
    activeDelivery: DeliveryContract | null,
    activeVehicle: VehicleConfig
  ): void {
    this.fullMapOverlayEl.classList.add('hidden');
    this.openModalKind = 'depot';
    this.modalTitleEl.textContent = `Delivery Depot — Available Orders (${activeVehicle.shortName}: max ${activeVehicle.maxCargoKg} kg)`;
    this.modalOverlayEl.classList.remove('hidden');

    const activeNote = activeDelivery
      ? `<div class="modal-notice">Currently delivering <b>${activeDelivery.cargoName}</b> to <b>${activeDelivery.clientName}</b>. Complete or cancel it to accept a new order.</div>`
      : '';

    const rows = contracts
      .map((c) => {
        const tooHeavy = c.cargoWeightKg > activeVehicle.maxCargoKg;
        const disabled = Boolean(activeDelivery) || tooHeavy;
        return `
          <div class="contract-card ${tooHeavy ? 'locked' : ''}">
            <div class="c-main">
              <div class="c-top">
                <span class="c-client">${c.clientName}</span>
                <span class="diff-badge ${c.difficulty}">${c.difficulty.toUpperCase()}</span>
              </div>
              <div class="c-region">${c.region} · ${c.distanceMeters} m from Depot</div>
              <div class="c-cargo">
                Cargo: <b>${c.cargoName}</b> (${c.cargoWeightKg} kg)
                ${tooHeavy ? `<span class="heavy-warn"> — Exceeds ${activeVehicle.maxCargoKg} kg limit!</span>` : ''}
              </div>
            </div>
            <div class="c-side">
              <div class="c-pay">$${c.payout.toLocaleString()}</div>
              <button class="c-accept" data-cid="${c.id}" ${disabled ? 'disabled' : ''}>
                ${tooHeavy ? 'Too Heavy' : 'Accept'}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    this.modalBodyEl.innerHTML = `
      ${activeNote}
      <div class="contracts-list">${rows}</div>
      <div class="modal-footer">
        <button class="pill-btn" id="btn-refresh-orders">Refresh Orders</button>
      </div>
    `;

    this.modalBodyEl.querySelectorAll('.c-accept').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = (btn as HTMLElement).dataset.cid!;
        this.actions.onAcceptContract(cid);
      });
    });
    this.modalBodyEl
      .querySelector('#btn-refresh-orders')
      ?.addEventListener('click', () => this.actions.onRefreshContracts());
  }

  public openGarageHubModal(company: CompanyState, activeVehicle: VehicleConfig): void {
    this.fullMapOverlayEl.classList.add('hidden');
    this.openModalKind = 'garage';
    this.modalTitleEl.textContent = `HQ Garage — ${activeVehicle.shortName} · Balance: $${company.cash.toLocaleString()}`;
    this.modalOverlayEl.classList.remove('hidden');

    this.modalBodyEl.innerHTML = `
      <div class="hub-grid">
        <button class="hub-card shop" id="btn-hub-shop">
          <div class="hub-badge">SHOP &amp; FLEET</div>
          <div class="hub-title">Vehicle Shop</div>
          <div class="hub-desc">Buy new backcountry rigs (${company.ownedVehicleIds.length}/3 owned) or switch your active vehicle.</div>
          <div class="hub-cta">Open Shop →</div>
        </button>
        <button class="hub-card custom" id="btn-hub-custom">
          <div class="hub-badge">WORKSHOP</div>
          <div class="hub-title">Customisation &amp; Upgrades</div>
          <div class="hub-desc">Upgrade engine, mud tires, suspension lift &amp; cargo capacity, or repaint your ${activeVehicle.shortName}.</div>
          <div class="hub-cta">Customise Rig →</div>
        </button>
      </div>
      <div class="modal-footer">
        <button class="pill-btn" id="btn-refuel">Top Up Fuel Tank (Free)</button>
        <button class="pill-btn danger" id="btn-reset-save">Reset Company Save</button>
      </div>
    `;

    this.modalBodyEl
      .querySelector('#btn-hub-shop')
      ?.addEventListener('click', () => this.actions.onOpenShop());
    this.modalBodyEl
      .querySelector('#btn-hub-custom')
      ?.addEventListener('click', () => this.actions.onOpenCustomise());
    this.modalBodyEl
      .querySelector('#btn-refuel')
      ?.addEventListener('click', () => this.actions.onRefuel());
    this.modalBodyEl
      .querySelector('#btn-reset-save')
      ?.addEventListener('click', () => this.actions.onResetSave());
  }

  public openShopModal(company: CompanyState, vehicles: VehicleConfig[]): void {
    this.openModalKind = 'garage';
    this.modalTitleEl.textContent = `Vehicle Shop & Fleet — Balance: $${company.cash.toLocaleString()}`;
    this.modalOverlayEl.classList.remove('hidden');

    const cards = vehicles
      .map((v) => {
        const owned = company.ownedVehicleIds.includes(v.id);
        const active = company.activeVehicleId === v.id;
        const canAfford = company.cash >= v.price;

        let btnHtml = '';
        if (active) {
          btnHtml = `<button class="veh-action active" disabled>Active Rig</button>`;
        } else if (owned) {
          btnHtml = `<button class="veh-action select" data-select="${v.id}">Drive This Rig</button>`;
        } else {
          btnHtml = `<button class="veh-action buy" data-buy="${v.id}" ${canAfford ? '' : 'disabled'}>Buy · $${v.price.toLocaleString()}</button>`;
        }

        return `
          <div class="garage-card ${active ? 'is-active' : ''}">
            <div class="g-info">
              <div class="g-name">${v.name}</div>
              <div class="g-desc">${v.description}</div>
              <div class="g-specs">
                <span>Weight: ${v.mass} kg</span>
                <span>Max Cargo: ${v.maxCargoKg} kg</span>
                <span>Peak Torque: ${v.peakTorque} Nm</span>
              </div>
            </div>
            <div class="g-side">${btnHtml}</div>
          </div>
        `;
      })
      .join('');

    this.modalBodyEl.innerHTML = `
      <div class="garage-list">${cards}</div>
      <div class="modal-footer">
        <button class="pill-btn" id="btn-back-hub">← Back to Garage</button>
        <button class="pill-btn" id="btn-goto-custom">Customise Active Rig →</button>
      </div>
    `;

    this.modalBodyEl.querySelectorAll('[data-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.actions.onSelectOwnedVehicle((btn as HTMLElement).dataset.select!);
      });
    });
    this.modalBodyEl.querySelectorAll('[data-buy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.actions.onBuyVehicle((btn as HTMLElement).dataset.buy!);
      });
    });
    this.modalBodyEl
      .querySelector('#btn-back-hub')
      ?.addEventListener('click', () => this.actions.onOpenGarageHub());
    this.modalBodyEl
      .querySelector('#btn-goto-custom')
      ?.addEventListener('click', () => this.actions.onOpenCustomise());
  }

  public openCustomiseModal(
    company: CompanyState,
    activeVehicle: VehicleConfig,
    custom: VehicleCustomisation
  ): void {
    this.openModalKind = 'garage';
    this.modalTitleEl.textContent = `Customise ${activeVehicle.name} — Balance: $${company.cash.toLocaleString()}`;
    this.modalOverlayEl.classList.remove('hidden');

    const renderUpgradeRow = (
      slot: keyof VehicleUpgrades,
      title: string,
      tiers: UpgradeTierDef[]
    ): string => {
      const lvl = custom.upgrades[slot];
      const maxLvl = tiers.length - 1;
      const cur = tiers[lvl];
      const next = tiers[lvl + 1];
      const pips = Array.from({ length: maxLvl }, (_, i) =>
        `<i class="u-pip ${i < lvl ? 'filled' : ''}"></i>`
      ).join('');
      const btn = next
        ? `<button class="veh-action buy" data-upgrade="${slot}" ${company.cash >= next.cost ? '' : 'disabled'}>Upgrade · $${next.cost.toLocaleString()}</button>`
        : `<button class="veh-action active" disabled>MAXED</button>`;

      return `
        <div class="upgrade-card">
          <div class="u-info">
            <div class="u-top">
              <span class="u-name">${title}</span>
              <span class="u-pips">${pips}</span>
            </div>
            <div class="u-cur">Current: <b>${cur.label}</b> (${cur.summary})</div>
            ${next ? `<div class="u-next">Next: ${next.label} — <span>${next.summary}</span></div>` : `<div class="u-next maxed">Fully upgraded!</div>`}
          </div>
          <div class="u-side">${btn}</div>
        </div>
      `;
    };

    const paintSwatches = PAINT_SWATCHES.map((sw) => {
      const hexStr = '#' + sw.hex.toString(16).padStart(6, '0');
      const isSelected = custom.paintColor === sw.hex;
      return `<button class="swatch-btn ${isSelected ? 'selected' : ''}" data-paint="${sw.hex}" title="${sw.name}" style="background:${hexStr}"></button>`;
    }).join('');

    const rimSwatches = RIM_SWATCHES.map((sw) => {
      const hexStr = '#' + sw.hex.toString(16).padStart(6, '0');
      const isSelected = custom.rimColor === sw.hex;
      return `<button class="swatch-btn ${isSelected ? 'selected' : ''}" data-rim="${sw.hex}" title="${sw.name}" style="background:${hexStr}"></button>`;
    }).join('');

    this.modalBodyEl.innerHTML = `
      <div class="custom-section">
        <div class="custom-label">BODY PAINT (FREE)</div>
        <div class="swatch-row">${paintSwatches}</div>
      </div>
      <div class="custom-section">
        <div class="custom-label">WHEEL RIM FINISH (FREE)</div>
        <div class="swatch-row">${rimSwatches}</div>
      </div>
      <div class="custom-label" style="margin-top:4px;">PERFORMANCE &amp; UTILITY UPGRADES</div>
      <div class="upgrades-list">
        ${renderUpgradeRow('engine', 'Engine Tune', ENGINE_UPGRADES)}
        ${renderUpgradeRow('tires', 'Tire Compound', TIRE_UPGRADES)}
        ${renderUpgradeRow('suspension', 'Suspension & Lift', SUSPENSION_UPGRADES)}
        ${renderUpgradeRow('cargo', 'Cargo Rack / Bed', CARGO_UPGRADES)}
      </div>
      <div class="modal-footer">
        <button class="pill-btn" id="btn-back-hub">← Back to Garage</button>
        <button class="pill-btn" id="btn-goto-shop">Vehicle Shop →</button>
      </div>
    `;

    this.modalBodyEl.querySelectorAll('[data-upgrade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = (btn as HTMLElement).dataset.upgrade as keyof VehicleUpgrades;
        this.actions.onBuyUpgrade(slot);
      });
    });
    this.modalBodyEl.querySelectorAll('[data-paint]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.actions.onSelectPaint(Number((btn as HTMLElement).dataset.paint));
      });
    });
    this.modalBodyEl.querySelectorAll('[data-rim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.actions.onSelectRimColor(Number((btn as HTMLElement).dataset.rim));
      });
    });
    this.modalBodyEl
      .querySelector('#btn-back-hub')
      ?.addEventListener('click', () => this.actions.onOpenGarageHub());
    this.modalBodyEl
      .querySelector('#btn-goto-shop')
      ?.addEventListener('click', () => this.actions.onOpenShop());
  }

  public setActiveVehicle(config: VehicleConfig): void {
    this.activeMaxRpmDisplay = config.maxRpmDisplay;
    this.activeProfile = config.engineSoundProfile;
    this.rpmTicksGroupEl.innerHTML = buildDialTicks(
      config.maxRpmDisplay,
      1000,
      4,
      config.redlineRpm * 0.87,
      1000
    );
    this.fuelTitleEl.textContent = config.engineSoundProfile === 'diesel' ? 'DIESEL' : 'FUEL';
    this.boostTitleEl.textContent = config.engineSoundProfile === 'diesel' ? 'BOOST' : 'LOAD';
    this.activeRigEl.textContent = `${config.shortName} (${config.maxCargoKg} kg max)`;
  }

  public updateCompanyHud(
    company: CompanyState,
    activeDelivery: DeliveryContract | null,
    distanceToDropoffMeters: number | null
  ): void {
    this.cashEl.textContent = `$${company.cash.toLocaleString()}`;
    this.deliveredEl.textContent = `${company.completedDeliveries} ${company.completedDeliveries === 1 ? 'delivery' : 'deliveries'}`;

    if (activeDelivery && distanceToDropoffMeters !== null) {
      this.deliveryBannerEl.classList.remove('hidden');
      this.deliveryDestEl.textContent = activeDelivery.clientName;
      this.deliveryMetaEl.textContent = `${activeDelivery.cargoName} (${activeDelivery.cargoWeightKg} kg) · +$${activeDelivery.payout.toLocaleString()}`;
      this.deliveryDistEl.textContent = `${Math.round(distanceToDropoffMeters)} m`;
    } else {
      this.deliveryBannerEl.classList.add('hidden');
    }
  }

  private sliderRow(
    id: string,
    label: string,
    val: number,
    min: number,
    max: number,
    step: number
  ): string {
    return `
      <div class="slider-row">
        <div class="slider-top">
          <span>${label}</span>
          <span id="${id}-val">${val.toFixed(2)}x</span>
        </div>
        <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}" />
      </div>
    `;
  }

  private bindSlider(
    root: HTMLElement,
    id: string,
    onChange: (value: number) => void
  ): void {
    const input = root.querySelector(`#${id}`) as HTMLInputElement;
    const valEl = root.querySelector(`#${id}-val`)!;
    input.addEventListener('input', () => {
      const v = parseFloat(input.value);
      valEl.textContent = `${v.toFixed(2)}x`;
      onChange(v);
    });
  }

  public update(
    tel: VehicleTelemetry,
    camPresetName: string,
    audioMuted: boolean
  ): void {
    const rpmFrac = Math.min(1, Math.max(0, tel.rpm / this.activeMaxRpmDisplay));
    const rpmDeg = -132 + rpmFrac * 264;
    this.rpmNeedleEl.setAttribute('transform', `rotate(${rpmDeg.toFixed(1)} 70 70)`);

    const speedFrac = Math.min(1, Math.max(0, tel.speedKmh / 120));
    const speedDeg = -132 + speedFrac * 264;
    this.speedNeedleEl.setAttribute('transform', `rotate(${speedDeg.toFixed(1)} 70 70)`);

    if (tel.transmissionType === 'cvt') {
      this.gearEl.textContent =
        tel.gear === -1 ? 'R' : tel.driveMode === '4L' ? 'L' : 'H';
      this.transBtn.textContent = 'CVT';
      this.transBtn.className = 'pz-lamp active-water';
    } else {
      this.gearEl.textContent =
        tel.gear === -1 ? 'R' : tel.gear === 0 ? 'N' : tel.gear.toString();
      this.transBtn.textContent = tel.autoTransmission ? 'AUTO' : 'MAN';
      this.transBtn.className = 'pz-lamp active-subtle';
    }

    this.speedDigitalEl.textContent = Math.round(tel.speedKmh).toString();
    this.odoEl.textContent = tel.tripKm.toFixed(1).padStart(5, '0');
    this.fuelFillEl.style.width = `${Math.max(0, Math.min(100, tel.fuelPct)).toFixed(1)}%`;

    const gaugeVal =
      this.activeProfile === 'diesel' ? tel.turboBoost : tel.engineLoad;
    this.boostFillEl.style.width = `${Math.max(0, Math.min(100, gaugeVal * 100)).toFixed(1)}%`;
    const boostValEl = this.boostFillEl.parentElement?.previousElementSibling?.querySelector('.boost-tag');
    if (boostValEl) {
      boostValEl.textContent =
        this.activeProfile === 'diesel'
          ? `${(tel.turboBoost * 1.4).toFixed(1)} bar`
          : `${Math.round(tel.engineLoad * 100)}%`;
    }

    this.driveBtn.textContent = tel.driveMode;
    this.driveBtn.className =
      tel.driveMode === '4L'
        ? 'pz-lamp active-amber'
        : tel.driveMode === '4H'
          ? 'pz-lamp active-green'
          : 'pz-lamp';

    this.diffBtn.textContent = tel.diffLock ? 'LOCK' : 'OPEN';
    this.diffBtn.className = tel.diffLock ? 'pz-lamp active-amber' : 'pz-lamp';

    this.lightsBtn.className = tel.headlightsOn ? 'pz-lamp active-green' : 'pz-lamp';
    this.handbrakeLampEl.className = tel.handbrake ? 'pz-lamp active-red' : 'pz-lamp';

    if (tel.bellyDragActive) {
      this.hazardLampEl.textContent = 'BELLY';
      this.hazardLampEl.className = 'pz-lamp static-lamp active-amber';
    } else if (tel.inWater) {
      this.hazardLampEl.textContent = 'FORD';
      this.hazardLampEl.className = 'pz-lamp static-lamp active-water';
    } else {
      this.hazardLampEl.textContent = 'OK';
      this.hazardLampEl.className = 'pz-lamp static-lamp';
    }

    this.camLabelEl.textContent = camPresetName;
    this.muteBtn.textContent = audioMuted ? 'Sound OFF' : 'Sound ON';

    // Live 4x4 Pitch & Roll bubble inclinometer gauges
    const pitchClamped = Math.max(-45, Math.min(45, tel.pitchDeg));
    const rollClamped = Math.max(-45, Math.min(45, tel.rollDeg));
    this.incPitchEl.textContent = `${Math.round(tel.pitchDeg)}°`;
    this.incRollEl.textContent = `${Math.round(tel.rollDeg)}°`;
    this.incPitchLine.setAttribute('transform', `rotate(${(-pitchClamped).toFixed(1)} 32 23)`);
    this.incRollLine.setAttribute('transform', `rotate(${rollClamped.toFixed(1)} 32 23)`);

    // Update collapsible wheel telemetry cards
    if (!this.telemetryPanelEl.classList.contains('hidden')) {
      for (let i = 0; i < 4; i++) {
        const w = tel.wheels[i];
        const ui = this.wheelCards[i];
        ui.cardEl.classList.toggle('airborne', !w.grounded);
        ui.surfEl.textContent = w.grounded ? SURFACES[w.surface].label : 'Air';

        const suspPct = Math.min(100, Math.max(0, w.compression * 100));
        ui.suspFillEl.style.width = `${suspPct}%`;

        const gripPct = Math.min(100, Math.max(0, w.gripUsed * 100));
        ui.gripFillEl.style.width = `${gripPct}%`;
        ui.gripFillEl.classList.toggle('slipping', Math.abs(w.slipRatio) > 0.45);

        ui.slipEl.textContent = `${Math.round(Math.abs(w.slipRatio) * 100)}%`;
        ui.sinkEl.textContent = `${Math.round(w.sinkDepth * 100)}cm`;
      }
    }
  }
}
