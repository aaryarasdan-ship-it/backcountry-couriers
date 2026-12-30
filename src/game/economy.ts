import {
  ClientLocation,
  CompanyState,
  DeliveryContract,
  TrailDifficulty,
  VehicleConfig,
  VehicleCustomisation,
  VehicleUpgrades,
} from '../types';
import { HQ_ZONES } from '../world/mapData';

const SAVE_KEY = 'backcountry_couriers_save_v2';

export interface UpgradeTierDef {
  label: string;
  cost: number;
  summary: string;
  mult: number;
}

export const ENGINE_UPGRADES: UpgradeTierDef[] = [
  { label: 'Stock Engine', cost: 0, summary: 'Baseline torque', mult: 1.0 },
  { label: 'Stage 1 Intake & Filter', cost: 220, summary: '+14% torque', mult: 1.14 },
  { label: 'Stage 2 Exhaust & Tune', cost: 480, summary: '+28% torque', mult: 1.28 },
  { label: 'Stage 3 Heavy-Duty Boost', cost: 920, summary: '+45% torque', mult: 1.45 },
];

export const TIRE_UPGRADES: UpgradeTierDef[] = [
  { label: 'Stock All-Terrain', cost: 0, summary: 'Baseline grip', mult: 1.0 },
  { label: 'Mud-Terrain Knobbies', cost: 240, summary: '+12% grip', mult: 1.12 },
  { label: 'Deep-Lug Bogger', cost: 520, summary: '+24% grip', mult: 1.24 },
  { label: 'Extreme Crawler Compound', cost: 960, summary: '+36% grip', mult: 1.36 },
];

export const SUSPENSION_UPGRADES: UpgradeTierDef[] = [
  { label: 'Stock Springs', cost: 0, summary: 'Baseline travel', mult: 1.0 },
  { label: 'Heavy Duty Lift Kit', cost: 200, summary: '+12% lift & stiffness', mult: 1.12 },
  { label: 'Long-Travel Reservoir', cost: 460, summary: '+24% lift & stiffness', mult: 1.24 },
  { label: 'Trophy Backcountry Coilovers', cost: 880, summary: '+36% lift & stiffness', mult: 1.36 },
];

export const CARGO_UPGRADES: UpgradeTierDef[] = [
  { label: 'Stock Rack / Bed', cost: 0, summary: 'Baseline capacity', mult: 1.0 },
  { label: 'Extended Utility Rack', cost: 260, summary: '+35% max cargo', mult: 1.35 },
  { label: 'Expedition Heavy Frame', cost: 620, summary: '+75% max cargo', mult: 1.75 },
];

export interface ColorSwatch {
  name: string;
  hex: number;
}

export const PAINT_SWATCHES: ColorSwatch[] = [
  { name: 'Bush Green', hex: 0x3b6e4c },
  { name: 'Terracotta Red', hex: 0xd45b38 },
  { name: 'Alpine Ochre', hex: 0xdfb13b },
  { name: 'Glacier Blue', hex: 0x3c7196 },
  { name: 'Slate Charcoal', hex: 0x3a4046 },
  { name: 'Heritage Cream', hex: 0xe6dfd0 },
];

export const RIM_SWATCHES: ColorSwatch[] = [
  { name: 'Heritage Cream', hex: 0xd9d2c3 },
  { name: 'Matte Black', hex: 0x262a2e },
  { name: 'Gunmetal Alloy', hex: 0x5c646c },
  { name: 'Rally Bronze', hex: 0xa67c46 },
];

export function getDefaultCustomisation(vehicleId: string): VehicleCustomisation {
  const defaultPaint =
    vehicleId === 'ute' ? 0xd45b38 : vehicleId === 'ssv' ? 0xdfb13b : 0x3b6e4c;
  const defaultRim =
    vehicleId === 'ute' ? 0xd9d2c3 : vehicleId === 'ssv' ? 0x2c3238 : 0x3b4046;
  return {
    paintColor: defaultPaint,
    rimColor: defaultRim,
    upgrades: { engine: 0, tires: 0, suspension: 0, cargo: 0 },
  };
}

/** Snapshot of unmodified base specs per vehicle so upgrading never compounds twice */
interface BaseStats {
  peakTorque: number;
  maxCargoKg: number;
  springRates: number[];
  restLengths: number[];
  maxTravels: number[];
}

interface CargoTemplate {
  name: string;
  minKg: number;
  maxKg: number;
}

const LIGHT_CARGO: CargoTemplate[] = [
  { name: 'Backcountry Mail & Parcels', minKg: 25, maxKg: 55 },
  { name: 'Groceries & Pantry Box', minKg: 40, maxKg: 80 },
  { name: 'Veterinary Medical Kit', minKg: 30, maxKg: 65 },
  { name: 'Chainsaw & Fuel Canisters', minKg: 55, maxKg: 95 },
  { name: 'Radio Repeater Spare Parts', minKg: 45, maxKg: 105 },
];

const MEDIUM_CARGO: CargoTemplate[] = [
  { name: 'Fencing Wire & Waratahs', minKg: 140, maxKg: 240 },
  { name: 'Portable Petrol Generator', minKg: 160, maxKg: 280 },
  { name: 'Solar Battery Bank', minKg: 180, maxKg: 300 },
  { name: 'Water Pump & Poly Pipe', minKg: 150, maxKg: 260 },
];

const HEAVY_CARGO: CargoTemplate[] = [
  { name: '200L Diesel Fuel Drums', minKg: 340, maxKg: 480 },
  { name: 'Milled Pine Timber Stack', minKg: 380, maxKg: 560 },
  { name: 'Cast-Iron Woodburner Stove', minKg: 350, maxKg: 520 },
];

const DIFFICULTY_MULT: Record<TrailDifficulty, number> = {
  road: 0.95,
  dirt: 1.35,
  mud: 1.75,
  extreme: 2.25,
};

export class CompanyManager {
  public state: CompanyState;
  public availableContracts: DeliveryContract[] = [];
  public activeDelivery: DeliveryContract | null = null;
  public onSaveListener: ((state: CompanyState, activeDelivery: DeliveryContract | null) => void) | null = null;
  private contractSeq = 1;
  private readonly baseStats = new Map<string, BaseStats>();

  constructor(
    private readonly clients: ClientLocation[],
    private readonly vehicles: VehicleConfig[]
  ) {
    for (const v of vehicles) {
      this.baseStats.set(v.id, {
        peakTorque: v.peakTorque,
        maxCargoKg: v.maxCargoKg,
        springRates: v.wheels.map((w) => w.springRate),
        restLengths: v.wheels.map((w) => w.restLength),
        maxTravels: v.wheels.map((w) => w.maxTravel),
      });
    }
    this.state = this.loadState();
    this.applyAllUpgradesToConfigs();
    this.refreshContracts();
  }

  private createFreshState(): CompanyState {
    const customisations: Record<string, VehicleCustomisation> = {};
    for (const v of this.vehicles) {
      customisations[v.id] = getDefaultCustomisation(v.id);
    }
    return {
      cash: 250,
      ownedVehicleIds: ['atv'], // Player starts ONLY with the Quad ATV!
      activeVehicleId: 'atv',
      completedDeliveries: 0,
      totalEarned: 0,
      customisations,
    };
  }

  private sanitizeState(parsed: Partial<CompanyState>): CompanyState {
    const validOwned = Array.isArray(parsed.ownedVehicleIds)
      ? parsed.ownedVehicleIds.filter((id) =>
          this.vehicles.some((v) => v.id === id)
        )
      : ['atv'];
    if (validOwned.length === 0) validOwned.push('atv');

    const activeId =
      parsed.activeVehicleId && validOwned.includes(parsed.activeVehicleId)
        ? parsed.activeVehicleId
        : validOwned[0];

    const customisations: Record<string, VehicleCustomisation> = {};
    for (const v of this.vehicles) {
      const def = getDefaultCustomisation(v.id);
      const saved = parsed.customisations?.[v.id];
      customisations[v.id] = saved
        ? {
            paintColor: typeof saved.paintColor === 'number' ? saved.paintColor : def.paintColor,
            rimColor: typeof saved.rimColor === 'number' ? saved.rimColor : def.rimColor,
            upgrades: {
              engine: saved.upgrades?.engine ?? 0,
              tires: saved.upgrades?.tires ?? 0,
              suspension: saved.upgrades?.suspension ?? 0,
              cargo: saved.upgrades?.cargo ?? 0,
            },
          }
        : def;
    }

    return {
      cash: typeof parsed.cash === 'number' ? parsed.cash : 250,
      ownedVehicleIds: validOwned,
      activeVehicleId: activeId,
      completedDeliveries: parsed.completedDeliveries ?? 0,
      totalEarned: parsed.totalEarned ?? 0,
      customisations,
    };
  }

  public importState(
    parsed: Partial<CompanyState>,
    activeDelivery: DeliveryContract | null = null
  ): void {
    this.state = this.sanitizeState(parsed);
    this.activeDelivery = activeDelivery;
    this.applyAllUpgradesToConfigs();
    this.saveLocalOnly();
    this.refreshContracts();
  }

  private loadState(): CompanyState {
    try {
      const raw = localStorage.getItem(SAVE_KEY) ?? localStorage.getItem('backcountry_couriers_save_v1');
      if (!raw) return this.createFreshState();
      const parsed = JSON.parse(raw) as Partial<CompanyState>;
      return this.sanitizeState(parsed);
    } catch {
      return this.createFreshState();
    }
  }

  public getCustomisation(vehicleId: string): VehicleCustomisation {
    if (!this.state.customisations[vehicleId]) {
      this.state.customisations[vehicleId] = getDefaultCustomisation(vehicleId);
    }
    return this.state.customisations[vehicleId];
  }

  public applyUpgradesToConfig(vehicle: VehicleConfig): void {
    const base = this.baseStats.get(vehicle.id);
    if (!base) return;
    const u = this.getCustomisation(vehicle.id).upgrades;

    const engMult = ENGINE_UPGRADES[u.engine]?.mult ?? 1;
    const tireMult = TIRE_UPGRADES[u.tires]?.mult ?? 1;
    const suspMult = SUSPENSION_UPGRADES[u.suspension]?.mult ?? 1;
    const cargoMult = CARGO_UPGRADES[u.cargo]?.mult ?? 1;

    vehicle.peakTorque = Math.round(base.peakTorque * engMult);
    vehicle.maxCargoKg = Math.round((base.maxCargoKg * cargoMult) / 5) * 5;
    vehicle.tuning.gripMultiplier = tireMult;

    for (let i = 0; i < vehicle.wheels.length; i++) {
      vehicle.wheels[i].springRate = Math.round(base.springRates[i] * (1 + (suspMult - 1) * 0.85));
      vehicle.wheels[i].restLength = base.restLengths[i] * (1 + (suspMult - 1) * 0.35);
      vehicle.wheels[i].maxTravel = base.maxTravels[i] * (1 + (suspMult - 1) * 0.45);
    }
  }

  private applyAllUpgradesToConfigs(): void {
    for (const v of this.vehicles) {
      this.applyUpgradesToConfig(v);
    }
  }

  public setPaintColor(vehicleId: string, hex: number): void {
    this.getCustomisation(vehicleId).paintColor = hex;
    this.save();
  }

  public setRimColor(vehicleId: string, hex: number): void {
    this.getCustomisation(vehicleId).rimColor = hex;
    this.save();
  }

  public buyUpgrade(
    vehicleId: string,
    slot: keyof VehicleUpgrades
  ): { ok: boolean; message: string } {
    const tiers =
      slot === 'engine'
        ? ENGINE_UPGRADES
        : slot === 'tires'
          ? TIRE_UPGRADES
          : slot === 'suspension'
            ? SUSPENSION_UPGRADES
            : CARGO_UPGRADES;

    const custom = this.getCustomisation(vehicleId);
    const currentLevel = custom.upgrades[slot];
    const nextTier = tiers[currentLevel + 1];
    if (!nextTier) {
      return { ok: false, message: 'Already at max level!' };
    }
    if (this.state.cash < nextTier.cost) {
      return {
        ok: false,
        message: `Need $${(nextTier.cost - this.state.cash).toLocaleString()} more.`,
      };
    }

    this.state.cash -= nextTier.cost;
    custom.upgrades[slot] = currentLevel + 1;
    const veh = this.vehicles.find((v) => v.id === vehicleId);
    if (veh) this.applyUpgradesToConfig(veh);
    this.save();
    return { ok: true, message: `Installed ${nextTier.label}!` };
  }

  private saveLocalOnly(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors
    }
  }

  public save(): void {
    this.saveLocalOnly();
    this.onSaveListener?.(this.state, this.activeDelivery);
  }

  public resetSave(): void {
    this.state = this.createFreshState();
    this.activeDelivery = null;
    this.applyAllUpgradesToConfigs();
    this.save();
    this.refreshContracts();
  }

  public isOwned(vehicleId: string): boolean {
    return this.state.ownedVehicleIds.includes(vehicleId);
  }

  public buyVehicle(vehicle: VehicleConfig): { ok: boolean; message: string } {
    if (this.isOwned(vehicle.id)) {
      return { ok: false, message: 'Already owned.' };
    }
    if (this.state.cash < vehicle.price) {
      return {
        ok: false,
        message: `Need $${(vehicle.price - this.state.cash).toLocaleString()} more.`,
      };
    }
    this.state.cash -= vehicle.price;
    this.state.ownedVehicleIds.push(vehicle.id);
    this.state.activeVehicleId = vehicle.id;
    this.save();
    this.refreshContracts();
    return { ok: true, message: `Purchased ${vehicle.name}!` };
  }

  public setActiveVehicleId(vehicleId: string): boolean {
    if (!this.isOwned(vehicleId)) return false;
    this.state.activeVehicleId = vehicleId;
    this.save();
    return true;
  }

  public getActiveVehicleConfig(): VehicleConfig {
    return (
      this.vehicles.find((v) => v.id === this.state.activeVehicleId) ??
      this.vehicles[0]
    );
  }

  public refreshContracts(): void {
    const shuffled = [...this.clients].sort(() => Math.random() - 0.5);
    const picked = shuffled.slice(0, 5);
    const contracts: DeliveryContract[] = [];

    for (let i = 0; i < picked.length; i++) {
      const client = picked[i];
      let pool = LIGHT_CARGO;
      if (i === 3) pool = MEDIUM_CARGO;
      if (i === 4) pool = this.isOwned('ssv') || this.isOwned('ute') ? HEAVY_CARGO : MEDIUM_CARGO;

      const tpl = pool[Math.floor(Math.random() * pool.length)];
      const weightKg = Math.round(
        tpl.minKg + Math.random() * (tpl.maxKg - tpl.minKg)
      );

      const dist = Math.round(
        Math.hypot(
          client.dropoffPos.x - HQ_ZONES.depotPad.x,
          client.dropoffPos.z - HQ_ZONES.depotPad.z
        )
      );

      const diffMult = DIFFICULTY_MULT[client.difficulty];
      const weightBonus = weightKg * 1.15;
      const rawPay = (130 + dist * 0.95 + weightBonus) * diffMult;
      const payout = Math.round(rawPay / 10) * 10;

      contracts.push({
        id: `ORD-${this.contractSeq++}`,
        clientId: client.id,
        clientName: client.name,
        region: client.region,
        difficulty: client.difficulty,
        cargoName: tpl.name,
        cargoWeightKg: weightKg,
        distanceMeters: dist,
        payout,
      });
    }

    this.availableContracts = contracts;
  }

  public acceptContract(contractId: string): { ok: boolean; message: string } {
    if (this.activeDelivery) {
      return { ok: false, message: 'Finish or cancel your current delivery first.' };
    }
    const contract = this.availableContracts.find((c) => c.id === contractId);
    if (!contract) return { ok: false, message: 'Contract not found.' };

    const activeVeh = this.getActiveVehicleConfig();
    if (contract.cargoWeightKg > activeVeh.maxCargoKg) {
      return {
        ok: false,
        message: `Too heavy for ${activeVeh.shortName} (max ${activeVeh.maxCargoKg} kg). Upgrade cargo or buy a bigger rig!`,
      };
    }

    this.activeDelivery = contract;
    this.availableContracts = this.availableContracts.filter(
      (c) => c.id !== contractId
    );
    this.save();
    return {
      ok: true,
      message: `Loaded ${contract.cargoName} (${contract.cargoWeightKg} kg) for ${contract.clientName}!`,
    };
  }

  public cancelActiveDelivery(): void {
    this.activeDelivery = null;
    this.save();
    this.refreshContracts();
  }

  public completeActiveDelivery(): DeliveryContract | null {
    if (!this.activeDelivery) return null;
    const done = this.activeDelivery;
    this.state.cash += done.payout;
    this.state.completedDeliveries += 1;
    this.state.totalEarned += done.payout;
    this.activeDelivery = null;
    this.save();
    this.refreshContracts();
    return done;
  }
}
