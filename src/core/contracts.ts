/**
 * Duggy Run – shared contracts between modules.
 *
 * ============================ WORLD CONVENTIONS ============================
 * - Units: meters, seconds, radians. Y is up. Road surface is at y = 0.
 * - Heading (yaw) θ: forward = (sin θ, 0, cos θ). Setting Object3D.rotation.y = θ
 *   makes a model that is built facing +Z face along `forward`.
 * - right = cross(forward, UP) = (-cos θ, 0, sin θ). Positive `lateral` = right side
 *   of the travel direction (as seen by the rider). Positive steer = turn right,
 *   which DECREASES θ.
 * - Every model (bike, dog, car, cow, prop) is built facing +Z with its origin at the
 *   ground-contact centre (bottom centre), sized in meters.
 * - Traffic keeps LEFT (Indian streets): vehicles going the same way as the route use
 *   negative lateral lanes, oncoming vehicles use positive lateral lanes.
 * ==========================================================================
 */
import type * as THREE from 'three';

export type ThemeId = 'colony' | 'market' | 'highway' | 'night';
export type Quality = 'low' | 'high';
export type TurnDir = 'left' | 'right' | 'straight';

/* ------------------------------------------------------------------ */
/* Level                                                               */
/* ------------------------------------------------------------------ */

export interface LevelConfig {
  level: number;
  seed: number;
  theme: ThemeId;
  // --- dog ---
  /** Normal running speed of the dog (m/s). */
  dogCruiseSpeed: number;
  /** Panic sprint speed when the player is close (m/s). */
  dogSprintSpeed: number;
  /** Seconds of close pressure (biker within ~15 m) needed to tire the dog out. */
  dogStamina: number;
  /** Seconds the dog stays tired (slow) after stamina runs out. */
  dogTiredTime: number;
  /** 0..1 how often the dog changes lanes / swerves. */
  dogSwerviness: number;
  // --- rules ---
  /** Route distance between biker and dog when the chase starts (m). */
  startGap: number;
  /** Dog escapes when route gap exceeds this (m). */
  escapeGap: number;
  /** 3D distance under which the catch meter fills (m). */
  catchRadius: number;
  /** Seconds the player must stay within catchRadius to catch the dog. */
  catchTime: number;
  // --- road generation ---
  /** 0..1 probability that the next route piece is a junction. */
  junctionChance: number;
  /** 0..1 probability that a non-junction piece is a curve (vs straight). */
  curveChance: number;
  // --- spawns (per 100 m of route) ---
  obstacleDensity: number;
  trafficDensity: number;
  coinDensity: number;
  /** 0..1 probability that an obstacle slot becomes a ramp. */
  rampChance: number;
}

/* ------------------------------------------------------------------ */
/* Track (owned by src/sim/track)                                      */
/* ------------------------------------------------------------------ */

export interface RouteSample {
  /** Route distance of this sample (m from start). */
  distance: number;
  /** Point on the route centre line (y = 0). */
  position: THREE.Vector3;
  /** Unit tangent of the route. */
  forward: THREE.Vector3;
  /** Unit right vector = cross(forward, UP). */
  right: THREE.Vector3;
  /** Yaw of `forward` (see conventions). */
  heading: number;
  /** Drivable half width of the road at this point (m). */
  halfWidth: number;
  /** Signed curvature 1/R. Positive = route bends to the right. */
  curvature: number;
  /** True while inside a junction area. */
  inJunction: boolean;
}

export interface RouteProjection {
  /** Route distance of the closest route point. */
  distance: number;
  /** Signed lateral offset from the route centre line (+ = right). */
  lateral: number;
  sample: RouteSample;
}

export interface ConstrainResult {
  /** True when the position was outside the drivable area and was pushed back. */
  hit: boolean;
  /** Unit wall normal (XZ plane) pointing back INTO the road. Valid when hit. */
  normal: THREE.Vector3;
  /** How far the point was pushed (m). */
  penetration: number;
}

export interface JunctionInfo {
  id: number;
  /** Route distance at the junction centre. */
  distance: number;
  position: THREE.Vector3;
  /** Direction the route (and therefore the dog) takes at this junction. */
  turn: TurnDir;
  /** All open directions, including `turn`. The others are short dead-end stubs. */
  exits: TurnDir[];
}

export interface RoadPolyline {
  id: number;
  kind: 'route' | 'stub' | 'junction';
  /** Centre line points in world space (y = 0). For junctions: the 4 corners of the square. */
  points: readonly THREE.Vector3[];
  halfWidth: number;
}

export interface ITrack {
  /** Furthest route distance that has been generated so far. */
  readonly generatedDistance: number;
  /**
   * Generate route pieces until `generatedDistance >= ahead`, and release pieces whose
   * end is before `behind` (route distance). Fires piece added/removed listeners.
   */
  update(behind: number, ahead: number): void;
  /** Sample the route at a route distance (clamped to generated range). */
  sample(distance: number, out?: RouteSample): RouteSample;
  /** Closest point on the ROUTE (not stubs) to `pos`. `hintDistance` speeds up the search. */
  project(pos: THREE.Vector3, hintDistance: number): RouteProjection;
  /**
   * Keep a circle of `radius` (XZ plane) inside the drivable area (route ∪ junctions ∪ stubs).
   * MUTATES `pos` (x/z only) when it is outside.
   */
  constrain(pos: THREE.Vector3, radius: number, hintDistance: number): ConstrainResult;
  /** Is the XZ point on any drivable surface (expanded by `margin`, default 0)? */
  isOnRoad(x: number, z: number, margin?: number): boolean;
  /** Junctions whose centre lies within [from, to] route distance. */
  getJunctions(fromDistance: number, toDistance: number): JunctionInfo[];
  /** Currently live road polylines (for the minimap). */
  getPolylines(): readonly RoadPolyline[];
}

/* ------------------------------------------------------------------ */
/* Bikes / progression                                                 */
/* ------------------------------------------------------------------ */

export type BikeModelId = 'scooter' | 'street' | 'dirt' | 'sport';

export interface BikeStats {
  /** Top speed without nitro (m/s). */
  topSpeed: number;
  /** Acceleration at low speed (m/s²). */
  accel: number;
  /** Braking deceleration (m/s²). */
  brake: number;
  /** Max yaw rate at mid speed (rad/s). */
  handling: number;
  /** 0..1 lateral grip (higher = less sliding). */
  grip: number;
  /** Top speed multiplier while nitro is active (e.g. 1.35). */
  nitroBoost: number;
  /** Seconds of nitro from a full tank. */
  nitroCapacity: number;
}

/* ------------------------------------------------------------------ */
/* Input (owned by src/input)                                          */
/* ------------------------------------------------------------------ */

export interface InputState {
  /** 0..1 – W / ArrowUp / touch gas. */
  throttle: number;
  /** 0..1 – S / ArrowDown / touch brake (reverses slowly when stopped). */
  brake: number;
  /** -1..1, + = right – A/D, ArrowLeft/Right, touch. */
  steer: number;
  /** Space – handbrake for sharp drift turns. */
  handbrake: boolean;
  /** Shift – nitro boost (held). */
  nitro: boolean;
  /** Edge-triggered flags: true only on the frame the key went down. */
  hornPressed: boolean;
  pausePressed: boolean;
  cameraPressed: boolean;
  /** Any key / tap / click this frame (used to skip the intro). */
  anyPressed: boolean;
}

export interface IInput {
  readonly state: InputState;
  /** Call once per frame AFTER the game consumed the state (clears edge flags). */
  endFrame(): void;
  /** Show/hide the on-screen touch controls (only shown on touch devices). */
  setTouchControlsVisible(visible: boolean): void;
  /** Release all keys (e.g. on blur/pause). */
  reset(): void;
  dispose(): void;
}

/* ------------------------------------------------------------------ */
/* Views (owned by src/render/entities)                                */
/* ------------------------------------------------------------------ */

export interface BikeViewState {
  /** Forward speed (m/s, may be negative when reversing). */
  speed: number;
  /** -1..1 steering input (+ = right). */
  steer: number;
  /** Visual lean angle in radians (+ = leaning right). */
  lean: number;
  braking: boolean;
  nitro: boolean;
  airborne: boolean;
  /** True on frames where the horn is being used (rider gesture), optional. */
  horn?: boolean;
}

export interface IBikeView {
  /** Position + yaw are set by the PlayerController on this root. Lean/pitch/wheels are internal. */
  readonly root: THREE.Group;
  setModel(model: BikeModelId, color: number): void;
  update(dt: number, s: BikeViewState): void;
  /** Start the crash tumble (~1.2 s). `dir` = world XZ direction of travel at impact. */
  crash(dir: THREE.Vector3): void;
  /** Restore upright pose after a crash. */
  resetPose(): void;
  /** Blink (respawn invulnerability). */
  setBlink(on: boolean): void;
  /** Intro: rider turns head towards the barking dog (world position) or back to forward (null). */
  lookAt(target: THREE.Vector3 | null): void;
}

export type DogMode =
  | 'idle'
  | 'bark'
  | 'run'
  | 'sprint'
  | 'tired'
  | 'jump'
  | 'caught'
  | 'escaped';

export interface DogViewState {
  speed: number;
  /** -1..1 turning amount for body bend (+ = right). */
  turn: number;
  mode: DogMode;
}

export interface IDogView {
  readonly root: THREE.Group;
  update(dt: number, s: DogViewState): void;
  /** Show a "WOOF!" speech bubble for `duration` seconds. */
  bark(duration?: number): void;
}

/* ------------------------------------------------------------------ */
/* Player (owned by src/sim/player)                                    */
/* ------------------------------------------------------------------ */

export interface PlayerState {
  position: THREE.Vector3;
  heading: number;
  /** World velocity (XZ plus vertical while airborne). */
  velocity: THREE.Vector3;
  /** Signed forward speed (m/s). */
  speed: number;
  routeDistance: number;
  lateral: number;
  steer: number;
  lean: number;
  throttle: number;
  braking: boolean;
  airborne: boolean;
  crashed: boolean;
  /** True during respawn blink; obstacles must not crash the player. */
  invulnerable: boolean;
  /** 0..1 nitro tank. */
  nitro: number;
  nitroActive: boolean;
}

/** Effects that obstacles / pickups can apply to the player. */
export interface IPlayerImpacts {
  /** Hard crash: tumble, then automatic respawn on the route. Ignored while invulnerable. */
  crash(impactNormal: THREE.Vector3): void;
  /** Soft collision: push out along normal and lose a fraction (0..1) of speed. */
  bounce(normal: THREE.Vector3, speedLoss: number): void;
  /** Multiply speed by factor (e.g. 0.85 for knocking a cone). */
  slowDown(factor: number): void;
  /** Reduced grip + wobble for `duration` s (oil / puddle). */
  slip(duration: number): void;
  /** Small hop + speed loss (pothole / speed breaker). 0..1 strength. */
  bump(strength: number): void;
  /** Ramp jump with an initial vertical speed (m/s). */
  launch(verticalSpeed: number): void;
  /** Add nitro (0..1 of a tank). */
  addNitro(amount: number): void;
}

export interface IPlayerController extends IPlayerImpacts {
  readonly state: PlayerState;
  readonly view: IBikeView;
  setStats(stats: BikeStats): void;
  /** Place the bike on the route, stopped, facing along the route. */
  reset(routeDistance: number, lateral?: number): void;
  /** `controlsEnabled` = false → coast to a stop (intro / results). */
  update(dt: number, input: InputState, controlsEnabled: boolean): void;
}

/* ------------------------------------------------------------------ */
/* Dog (owned by src/sim/dog)                                          */
/* ------------------------------------------------------------------ */

export interface DogState {
  position: THREE.Vector3;
  heading: number;
  speed: number;
  routeDistance: number;
  lateral: number;
  mode: DogMode;
  /** 0..1 remaining energy; drains while the biker keeps the pressure on. */
  stamina: number;
}

export interface IDogController {
  readonly state: DogState;
  readonly view: IDogView;
  setLevel(level: LevelConfig): void;
  /** Place the dog at a route position facing `faceHeading` (defaults to route heading). */
  reset(routeDistance: number, lateral: number, faceHeading?: number): void;
  /** Intro: stand facing the player and bark. */
  startIntro(): void;
  /** Turn around and start running away along the route. */
  startChase(): void;
  /** Dog is caught: stop, sit, wag tail. */
  setCaught(): void;
  update(dt: number, player: PlayerState, obstacles: IObstacleQuery): void;
}

/* ------------------------------------------------------------------ */
/* Obstacles / traffic / pickups (owned by src/sim/obstacles)          */
/* ------------------------------------------------------------------ */

export type ObstacleKind =
  | 'cone'
  | 'barrier'
  | 'crate'
  | 'trashBin'
  | 'roadblock'
  | 'puddle'
  | 'pothole'
  | 'speedBreaker'
  | 'ramp'
  | 'parkedCar'
  | 'car'
  | 'autoRickshaw'
  | 'bus'
  | 'cow'
  | 'fruitCart';

export interface ObstacleInfo {
  kind: ObstacleKind;
  position: THREE.Vector3;
  /** Approximate XZ radius for avoidance. */
  radius: number;
  routeDistance: number;
  lateral: number;
  /** Solid obstacles must be avoided by the dog (it hops over cones/puddles/potholes). */
  solid: boolean;
  /** Signed speed along the route (m/s) for moving traffic, 0 for static. */
  routeSpeed: number;
}

export interface IObstacleQuery {
  /** Obstacles with route distance in [from, to]. */
  query(fromDistance: number, toDistance: number): readonly ObstacleInfo[];
}

export interface IObstacleManager extends IObstacleQuery {
  readonly group: THREE.Group;
  /** Clear everything and prepare for a new level. */
  reset(level: LevelConfig): void;
  /**
   * Spawn ahead of / despawn behind the player, move traffic and cows, animate pickups,
   * and resolve player collisions by calling `player` impacts.
   * Emits GameEvents (coin, crash, nearMiss, ...). `spawnEnabled` false = no new spawns.
   */
  update(dt: number, player: IPlayerController, dog: DogState, spawnEnabled: boolean): void;
  /** Remove obstacles/traffic around a route distance (used when respawning the player). */
  clearAround(routeDistance: number, radius: number): void;
}

/* ------------------------------------------------------------------ */
/* Camera (owned by src/render/camera)                                 */
/* ------------------------------------------------------------------ */

export type CameraMode = 'chase' | 'introDog' | 'introBiker' | 'orbit' | 'caught';

export interface CameraContext {
  player: PlayerState;
  dogPosition: THREE.Vector3;
  dogHeading: number;
}

export interface ICameraRig {
  readonly camera: THREE.PerspectiveCamera;
  setMode(mode: CameraMode): void;
  /** Toggle chase distance presets (C key). */
  cycleChaseView(): void;
  /** Snap to the target pose of the current mode (no smoothing). */
  cut(): void;
  shake(intensity: number): void;
  resize(width: number, height: number): void;
  update(dt: number, ctx: CameraContext): void;
}

/* ------------------------------------------------------------------ */
/* UI (owned by src/ui)                                                */
/* ------------------------------------------------------------------ */

export interface HudData {
  level: number;
  speedKmh: number;
  /** Route gap to the dog (m). */
  gap: number;
  escapeGap: number;
  /** 0..1 catch meter. */
  catchProgress: number;
  /** 0..1 nitro tank. */
  nitro: number;
  nitroActive: boolean;
  /** Coins collected this run. */
  runCoins: number;
  /** 0..1 dog stamina and whether it is tired (catch window!). */
  dogStamina: number;
  dogTired: boolean;
  /** Elapsed chase time (s). */
  time: number;
  /** Upcoming turn hint: the dog is about to turn at a junction. */
  turnHint: TurnDir | null;
  minimap: {
    playerX: number;
    playerZ: number;
    playerHeading: number;
    dogX: number;
    dogZ: number;
    polylines: readonly RoadPolyline[];
  };
}

export interface RunResult {
  outcome: 'caught' | 'escaped';
  level: number;
  time: number;
  /** Coins collected on the road. */
  runCoins: number;
  /** Bonus coins for catching (0 when escaped). */
  bonusCoins: number;
  stars: 0 | 1 | 2 | 3;
  nearMisses: number;
  jumps: number;
  crashes: number;
}

export interface UIHandlers {
  onPlay(): void;
  onResume(): void;
  onRestart(): void;
  onNextLevel(): void;
  onMainMenu(): void;
  onPause(): void;
  /** Rewarded ad to double the run coins. Resolves true when the reward was granted. */
  onDoubleCoins(): Promise<boolean>;
  /** Called whenever garage purchases / selections or settings change. */
  onProgressChanged(): void;
}

export interface IUI {
  showLoading(progress: number): void;
  showMenu(): void;
  showHud(): void;
  updateHud(d: HudData): void;
  /** Big centre banner, e.g. "WOOF!", "CHASE!", "CAUGHT!", "ESCAPED!" */
  flash(text: string, kind?: 'info' | 'good' | 'bad', duration?: number): void;
  /** Small toast, e.g. "+50 NEAR MISS". */
  toast(text: string): void;
  showIntroSkip(visible: boolean): void;
  showPause(): void;
  showResult(r: RunResult): void;
  hideAll(): void;
}

/* ------------------------------------------------------------------ */
/* Game events (bus in src/core/events.ts)                             */
/* ------------------------------------------------------------------ */

export type GameEvent =
  | { type: 'coin'; value: number }
  | { type: 'nitroPickup' }
  | { type: 'nitroStart' }
  | { type: 'crash'; speed: number }
  | { type: 'bounce'; speed: number }
  | { type: 'coneHit' }
  | { type: 'bump' }
  | { type: 'slip' }
  | { type: 'jump' }
  | { type: 'land'; airtime: number }
  | { type: 'nearMiss' }
  | { type: 'horn' }
  | { type: 'bark' }
  | { type: 'dogTurn'; dir: TurnDir }
  | { type: 'dogTired' }
  | { type: 'caught' }
  | { type: 'escaped' }
  | { type: 'uiClick' };

/* ------------------------------------------------------------------ */
/* Progression / save (owned by src/sim/progress)                      */
/* ------------------------------------------------------------------ */

export type BikeId = 'scooty' | 'street150' | 'dirtking' | 'thunder';
export type UpgradeKind = 'engine' | 'handling' | 'nitro';
export const MAX_UPGRADE = 5;

export interface BikeDef {
  id: BikeId;
  name: string;
  model: BikeModelId;
  /** Coin price (0 = free starter bike). */
  price: number;
  base: BikeStats;
  /** Paint colours (hex numbers). Index 0 is the default. */
  colors: number[];
  description: string;
}

export interface UpgradeLevels {
  engine: number;
  handling: number;
  nitro: number;
}

export interface Settings {
  /** 0..1 */
  sfx: number;
  /** 0..1 */
  music: number;
  quality: Quality;
}

export interface SaveData {
  version: 1;
  coins: number;
  /** Highest unlocked level. */
  highestLevel: number;
  /** Level that PLAY starts. */
  currentLevel: number;
  selectedBike: BikeId;
  ownedBikes: BikeId[];
  /** Selected colour index per bike. */
  bikeColor: Partial<Record<BikeId, number>>;
  upgrades: Partial<Record<BikeId, UpgradeLevels>>;
  settings: Settings;
  /** Best stars per level. */
  stars: Record<number, number>;
  /** Best catch time per level (s). */
  bestTimes: Record<number, number>;
  stats: { runs: number; catches: number; crashes: number; coinsEarned: number };
  tutorialDone: boolean;
  daily: { lastClaim: string | null; streak: number };
}

export interface IProgress {
  readonly data: SaveData;
  load(): Promise<void>;
  /** Persist (debounced). */
  save(): void;
  addCoins(n: number): void;
  /** Spend coins if affordable. */
  trySpend(n: number): boolean;
  /** Update stats/stars/best time; when caught, unlock + select the next level. Does NOT add coins. */
  recordRun(r: RunResult): void;
  ownsBike(id: BikeId): boolean;
  buyBike(id: BikeId): boolean;
  selectBike(id: BikeId): void;
  setBikeColor(id: BikeId, colorIndex: number): void;
  getUpgrades(id: BikeId): UpgradeLevels;
  /** Cost of the next upgrade level, or null when maxed. */
  upgradeCost(id: BikeId, kind: UpgradeKind): number | null;
  buyUpgrade(id: BikeId, kind: UpgradeKind): boolean;
  getSelectedBike(): { def: BikeDef; color: number; stats: BikeStats };
  setSettings(patch: Partial<Settings>): void;
  canClaimDaily(): boolean;
  dailyRewardAmount(): number;
  /** Grants and returns the daily reward (0 if not claimable). */
  claimDaily(): number;
  onChange(cb: () => void): () => void;
}
