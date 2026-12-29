import type { ObstacleKind, ThemeId } from '../../core/contracts';

/** Tuning constants for spawning, traffic, collisions and pickups. */
export const OBS_TUNING = {
  /** Content is generated up to this far ahead of the player (m). */
  spawnAhead: 220,
  /** Content more than this far behind the player is removed (m). */
  despawnBehind: 40,
  /** Traffic further ahead than this is removed (m). */
  despawnAhead: 320,
  /** Nothing spawns before this route distance (intro area). */
  minSpawnDistance: 90,
  /** Keep spawns this far from junction areas (m). */
  junctionMargin: 6,
  /** Minimum free road between two obstacle rows (m). */
  minRowGap: 12,
  /** Longest pattern extent (m) – generation waits until the track covers it. */
  maxPatternLength: 42,
  /** Coins per line and spacing. */
  coinLineMin: 5,
  coinLineMax: 8,
  coinSpacing: 3,
  coinHeight: 1,
  /** Nitro canister spacing (m). */
  nitroSpacingMin: 220,
  nitroSpacingMax: 280,
  nitroAmount: 0.35,
  collectRadius: 1.4,
  /** Rider centre height used for 3D pickup checks while airborne. */
  riderCentreHeight: 0.9,
  collectHeightTolerance: 1.5,
  coinSpinSpeed: 3,
  /** Player collision shape: capsule along heading. */
  playerLength: 1.8,
  playerRadius: 0.45,
  /** Closing speed (m/s) above which a hard obstacle crashes the player. */
  crashSpeed: 9,
  bounceSpeedLoss: 0.5,
  bounceCooldown: 0.35,
  coneSlowDown: 0.92,
  knockSlowDown: 0.8,
  puddleSlip: 1.2,
  potholeBump: 0.6,
  speedBreakerBump: 0.35,
  speedBreakerMinSpeed: 12,
  rampBaseLaunch: 6,
  rampSpeedLaunch: 0.22,
  rampMaxHeadingDiff: Math.PI / 3,
  /** Near miss. */
  nearMissClearance: 1.6,
  nearMissMinSpeed: 15,
  /** Knocked props. */
  debrisGravity: 18,
  debrisLifetime: 3,
  /** Traffic. */
  sameDirSpeed: [6, 13] as const,
  oncomingSpeed: [8, 14] as const,
  sameDirChance: 0.55,
  followGap: 8,
  staticStopGap: 3,
  trafficAccel: 3,
  trafficDecel: 12,
  comfortDecel: 6,
  laneChangeTime: [1.6, 2.2] as const,
  laneChangeInterval: [6, 14] as const,
  laneChangeChance: 0.35,
  laneChangeMinSpeed: 2,
  /** Lane-change progress rate (fraction) while stopped half-merged. */
  laneCreepFactor: 0.3,
  /** Cows. */
  cowWalkSpeed: 1,
  cowEdge: 5.6,
  cowPause: [2, 5] as const,
  /** Average coins per line, used to convert coinDensity (coins / 100 m) into line spacing. */
  avgCoinsPerLine: 6.5,
} as const;

export type PatternId =
  | 'coneLine'
  | 'coneDivider'
  | 'barrierPair'
  | 'construction'
  | 'potholes'
  | 'puddle'
  | 'speedBreaker'
  | 'parked'
  | 'fruitCart'
  | 'trashBins'
  | 'cowStand'
  | 'cowCross'
  | 'crates';

export const PATTERN_WEIGHTS: Record<ThemeId, Record<PatternId, number>> = {
  colony: {
    coneLine: 1,
    coneDivider: 0.4,
    barrierPair: 0.8,
    construction: 0.5,
    potholes: 1,
    puddle: 0.7,
    speedBreaker: 1,
    parked: 1,
    fruitCart: 0.4,
    trashBins: 1,
    cowStand: 0.7,
    cowCross: 0.7,
    crates: 0.4,
  },
  market: {
    coneLine: 0.6,
    coneDivider: 0.3,
    barrierPair: 0.6,
    construction: 0.4,
    potholes: 0.8,
    puddle: 0.8,
    speedBreaker: 0.6,
    parked: 0.8,
    fruitCart: 1.5,
    trashBins: 1,
    cowStand: 1,
    cowCross: 1,
    crates: 1.2,
  },
  highway: {
    coneLine: 1.4,
    coneDivider: 0.8,
    barrierPair: 1.4,
    construction: 1.2,
    potholes: 0.8,
    puddle: 0.4,
    speedBreaker: 0.2,
    parked: 0.3,
    fruitCart: 0.1,
    trashBins: 0.2,
    cowStand: 0.4,
    cowCross: 0.5,
    crates: 0.3,
  },
  night: {
    coneLine: 1.2,
    coneDivider: 0.5,
    barrierPair: 1.2,
    construction: 1,
    potholes: 1,
    puddle: 1,
    speedBreaker: 0.6,
    parked: 1,
    fruitCart: 0.4,
    trashBins: 0.6,
    cowStand: 0.5,
    cowCross: 0.5,
    crates: 0.6,
  },
};

export type TrafficKind = 'car' | 'autoRickshaw' | 'bus';

export const TRAFFIC_WEIGHTS: Record<ThemeId, Record<TrafficKind, number>> = {
  colony: { car: 0.5, autoRickshaw: 0.4, bus: 0.1 },
  market: { car: 0.3, autoRickshaw: 0.6, bus: 0.1 },
  highway: { car: 0.55, autoRickshaw: 0.15, bus: 0.3 },
  night: { car: 0.5, autoRickshaw: 0.35, bus: 0.15 },
};

/** Number of model variants requested per kind (colours etc.). */
export const MODEL_VARIANTS: Partial<Record<ObstacleKind, number>> = {
  car: 4,
  parkedCar: 4,
  autoRickshaw: 3,
  bus: 3,
  cow: 3,
  fruitCart: 3,
  crate: 2,
};

/** Obstacles the dog must steer around (it hops over the rest). */
export const DOG_SOLID: Record<ObstacleKind, boolean> = {
  cone: false,
  barrier: true,
  crate: true,
  trashBin: true,
  roadblock: true,
  puddle: false,
  pothole: false,
  speedBreaker: false,
  ramp: true,
  parkedCar: true,
  car: true,
  autoRickshaw: true,
  bus: true,
  cow: true,
  fruitCart: true,
};

/** Flat obstacles that traffic drives over and coins may float above. */
export const FLAT_KINDS: Record<ObstacleKind, boolean> = {
  cone: false,
  barrier: false,
  crate: false,
  trashBin: false,
  roadblock: false,
  puddle: true,
  pothole: true,
  speedBreaker: true,
  ramp: false,
  parkedCar: false,
  car: false,
  autoRickshaw: false,
  bus: false,
  cow: false,
  fruitCart: false,
};

/** Hard obstacles: crash at speed, bounce otherwise. */
export const HARD_KINDS: Record<ObstacleKind, boolean> = {
  cone: false,
  barrier: true,
  crate: false,
  trashBin: false,
  roadblock: true,
  puddle: false,
  pothole: false,
  speedBreaker: false,
  ramp: false,
  parkedCar: true,
  car: true,
  autoRickshaw: true,
  bus: true,
  cow: true,
  fruitCart: true,
};
