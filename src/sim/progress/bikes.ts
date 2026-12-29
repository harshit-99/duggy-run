import { MAX_UPGRADE } from '../../core/contracts';
import type { BikeDef, BikeId, BikeStats, UpgradeKind, UpgradeLevels } from '../../core/contracts';

/**
 * Bike catalogue + upgrade maths.
 *
 * Balance reference (src/game/levels.ts): dog cruise/sprint is 13/21 m/s at level 1 and
 * 20/30 m/s at level 15+. A free Zippy scooter (24 m/s) out-runs the level 1–3 dog comfortably,
 * but by levels 8–10 (cruise ≈ 16.5–17.5, sprint ≈ 25.5–27 m/s) it needs upgrades or a
 * better bike. A fully upgraded Thunder R reaches ≈ 46 m/s (≈ 65 m/s with nitro).
 */

export const BIKE_IDS: readonly BikeId[] = ['scooty', 'street150', 'dirtking', 'thunder'];
export const UPGRADE_KINDS: readonly UpgradeKind[] = ['engine', 'handling', 'nitro'];

/** Base upgrade price per level (index = current level, 0..MAX_UPGRADE-1), before the bike tier multiplier. */
export const UPGRADE_COSTS: readonly number[] = [100, 220, 400, 650, 1000];

/** Pricier bikes have pricier upgrades. */
export const UPGRADE_COST_MULTIPLIER: Readonly<Record<BikeId, number>> = {
  scooty: 1,
  street150: 1.4,
  dirtking: 2,
  thunder: 2.6,
};

/** Per upgrade level effects (applied linearly to the bike's base stats). */
export const UPGRADE_EFFECTS = {
  /** +5 % top speed per engine level (×1.25 at max). */
  engineTopSpeed: 0.05,
  /** +6 % acceleration per engine level. */
  engineAccel: 0.06,
  /** +5 % yaw rate per handling level. */
  handling: 0.05,
  /** +0.025 grip per handling level (capped at GRIP_CAP). */
  grip: 0.025,
  /** +4 % brakes per handling level. */
  brake: 0.04,
  /** +0.5 s nitro tank per nitro level. */
  nitroCapacity: 0.5,
  /** +0.015 nitro speed multiplier per nitro level. */
  nitroBoost: 0.015,
} as const;

export const GRIP_CAP = 0.98;

export const BIKES: BikeDef[] = [
  {
    id: 'scooty',
    name: 'Zippy',
    model: 'scooter',
    price: 0,
    base: { topSpeed: 24, accel: 7, brake: 14, handling: 1.9, grip: 0.75, nitroBoost: 1.3, nitroCapacity: 3 },
    colors: [0xff4d6d, 0x4cc9f0, 0xffd60a, 0x80ed99, 0xc77dff, 0xffffff],
    description: 'A peppy little scooter. Easy to ride and perfect for chasing puppies around the colony!',
  },
  {
    id: 'street150',
    name: 'City 150',
    model: 'street',
    price: 600,
    base: { topSpeed: 29, accel: 8.5, brake: 16, handling: 2.0, grip: 0.78, nitroBoost: 1.32, nitroCapacity: 3.5 },
    colors: [0x1d4ed8, 0xe63946, 0x111827, 0xf77f00, 0x2a9d8f],
    description: 'A trusty city commuter with more power. Great all-rounder for bazaar streets.',
  },
  {
    id: 'dirtking',
    name: 'Dirt King',
    model: 'dirt',
    price: 1500,
    base: { topSpeed: 32, accel: 10, brake: 18, handling: 2.4, grip: 0.86, nitroBoost: 1.33, nitroCapacity: 4 },
    colors: [0xff7b00, 0x38b000, 0xfee440, 0x00bbf9, 0xf15bb5],
    description: 'Knobbly tyres and super grip. Carves sharp turns and lands big jumps like a champ.',
  },
  {
    id: 'thunder',
    name: 'Thunder R',
    model: 'sport',
    price: 3500,
    base: { topSpeed: 37, accel: 11.5, brake: 19, handling: 2.1, grip: 0.8, nitroBoost: 1.35, nitroCapacity: 4.5 },
    colors: [0xd90429, 0x3a0ca3, 0x00f5d4, 0xffbe0b, 0x0b0b0b, 0xfafafa],
    description: 'The fastest bike in town. Blazing top speed and a huge nitro kick. Hold on tight!',
  },
];

const BIKE_MAP = new Map<BikeId, BikeDef>(BIKES.map((b) => [b.id, b]));

export function isBikeId(v: unknown): v is BikeId {
  return typeof v === 'string' && BIKE_MAP.has(v as BikeId);
}

export function isUpgradeKind(v: unknown): v is UpgradeKind {
  return v === 'engine' || v === 'handling' || v === 'nitro';
}

/** Bike definition by id (falls back to the starter scooter for unknown ids). */
export function getBikeDef(id: BikeId): BikeDef {
  return BIKE_MAP.get(id) ?? BIKES[0];
}

export function emptyUpgrades(): UpgradeLevels {
  return { engine: 0, handling: 0, nitro: 0 };
}

const lvl = (v: number): number => (Number.isFinite(v) ? Math.min(MAX_UPGRADE, Math.max(0, Math.floor(v))) : 0);

/** Effective stats of a bike with the given upgrade levels (levels are clamped to 0..MAX_UPGRADE). */
export function getBikeStats(def: BikeDef, up: UpgradeLevels): BikeStats {
  const e = lvl(up.engine);
  const h = lvl(up.handling);
  const n = lvl(up.nitro);
  const b = def.base;
  const fx = UPGRADE_EFFECTS;
  return {
    topSpeed: b.topSpeed * (1 + fx.engineTopSpeed * e),
    accel: b.accel * (1 + fx.engineAccel * e),
    brake: b.brake * (1 + fx.brake * h),
    handling: b.handling * (1 + fx.handling * h),
    grip: Math.min(GRIP_CAP, b.grip + fx.grip * h),
    nitroBoost: b.nitroBoost + fx.nitroBoost * n,
    nitroCapacity: b.nitroCapacity + fx.nitroCapacity * n,
  };
}

/** Stats with every upgrade maxed (for garage comparison bars). */
export function getMaxedBikeStats(def: BikeDef): BikeStats {
  return getBikeStats(def, { engine: MAX_UPGRADE, handling: MAX_UPGRADE, nitro: MAX_UPGRADE });
}

/**
 * Price of buying the upgrade level after `currentLevel` for a bike,
 * or null when already at MAX_UPGRADE.
 */
export function getUpgradeCost(id: BikeId, currentLevel: number): number | null {
  const l = lvl(currentLevel);
  if (l >= MAX_UPGRADE) return null;
  const base = UPGRADE_COSTS[Math.min(l, UPGRADE_COSTS.length - 1)];
  const mult = UPGRADE_COST_MULTIPLIER[id] ?? 1;
  return Math.round((base * mult) / 10) * 10;
}

/** Normalisation ceilings for 0..1 stat bars (roughly the best maxed-out value in the garage). */
export const STAT_BAR_MAX = {
  topSpeed: 47,
  accel: 15,
  handling: 3,
  nitro: 7.5,
} as const;

/** 0..1 ratings for garage stat bars. `nitro` blends tank size and boost. */
export function getStatRatings(stats: BikeStats): { speed: number; accel: number; handling: number; nitro: number } {
  const c = (v: number): number => Math.min(1, Math.max(0, v));
  return {
    speed: c(stats.topSpeed / STAT_BAR_MAX.topSpeed),
    accel: c(stats.accel / STAT_BAR_MAX.accel),
    handling: c((stats.handling / STAT_BAR_MAX.handling) * 0.7 + stats.grip * 0.3),
    nitro: c((stats.nitroCapacity / STAT_BAR_MAX.nitro) * 0.6 + ((stats.nitroBoost - 1) / 0.5) * 0.4),
  };
}

/** m/s → km/h, rounded (handy for UI labels). */
export const toKmh = (ms: number): number => Math.round(ms * 3.6);
