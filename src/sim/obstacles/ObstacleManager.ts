import * as THREE from 'three';
import type {
  DogState,
  IObstacleManager,
  IPlayerController,
  ITrack,
  LevelConfig,
  ObstacleInfo,
  ObstacleKind,
  PlayerState,
  RouteSample,
} from '../../core/contracts';
import { events } from '../../core/events';
import { angleDelta, clamp, dampAngle, lerp, smoothstep } from '../../core/math';
import { Rng } from '../../core/rng';
import { OBSTACLE_SIZES, ROAD } from '../../core/sizes';
import { getLevelConfig } from '../../game/levels';
import { createObstacleModel, createPickupModel } from '../../render/entities';
import { capsuleVsObb, makeContact } from './collision';
import {
  DOG_SOLID,
  FLAT_KINDS,
  HARD_KINDS,
  MODEL_VARIANTS,
  OBS_TUNING as T,
  PATTERN_WEIGHTS,
  TRAFFIC_WEIGHTS,
  type PatternId,
  type TrafficKind,
} from './tuning';

type Category = 'static' | 'traffic' | 'cow';
export type PickupKind = 'coin' | 'nitro';

/** ObstacleInfo plus the lateral speed (m/s, + = right) so the dog can predict lane changes / walking cows. */
export interface ObstacleInfoEx extends ObstacleInfo {
  lateralSpeed: number;
}

interface Entity {
  kind: ObstacleKind;
  cat: Category;
  obj: THREE.Object3D | null;
  poolKey: string;
  d: number;
  lat: number;
  /** Yaw relative to the route heading (π for oncoming traffic). */
  yawOff: number;
  heading: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  y: number;
  halfW: number;
  halfL: number;
  height: number;
  boundR: number;
  /** Half extents across / along the road (depend on yawOff). */
  halfAcross: number;
  halfAlong: number;
  solid: boolean;
  flat: boolean;
  hard: boolean;
  info: ObstacleInfoEx;
  dead: boolean;
  placed: boolean;
  // knocked prop
  knocked: boolean;
  kvx: number;
  kvy: number;
  kvz: number;
  spinX: number;
  spinZ: number;
  kt: number;
  // interaction
  used: boolean;
  touching: boolean;
  bounceCd: number;
  nearArmed: boolean;
  nearDone: boolean;
  // traffic
  dir: 1 | -1;
  cruise: number;
  speed: number;
  latVel: number;
  latFrom: number;
  latTo: number;
  laneT: number;
  laneDur: number;
  laneTimer: number;
  laneCd: number;
  // cow
  cowWalker: boolean;
  cowMoving: boolean;
  cowDir: 1 | -1;
  cowTimer: number;
}

interface Pickup {
  kind: PickupKind;
  obj: THREE.Object3D | null;
  d: number;
  lat: number;
  baseY: number;
  pos: THREE.Vector3;
  phase: number;
  collected: boolean;
  ct: number;
  dead: boolean;
}

const LANES = ROAD.lanes;

/** Extent along the route (m) of each pattern, from its start distance. */
const PATTERN_LENGTH: Record<PatternId | 'ramp', number> = {
  coneLine: 15,
  coneDivider: 21,
  barrierPair: 0,
  construction: 16,
  potholes: 8,
  puddle: 5,
  speedBreaker: 0,
  parked: 6,
  fruitCart: 2.5,
  trashBins: 2.5,
  cowStand: 1,
  cowCross: 0,
  crates: 0,
  ramp: 40,
};

const makeSample = (): RouteSample => ({
  distance: 0,
  position: new THREE.Vector3(),
  forward: new THREE.Vector3(0, 0, 1),
  right: new THREE.Vector3(-1, 0, 0),
  heading: 0,
  halfWidth: ROAD.halfWidth,
  curvature: 0,
  inJunction: false,
});

const moveTowards = (v: number, target: number, maxDelta: number): number =>
  v < target ? Math.min(target, v + maxDelta) : Math.max(target, v - maxDelta);

function weightedPick<K extends string>(rng: Rng, weights: Record<K, number>): K {
  let total = 0;
  for (const k in weights) total += weights[k];
  let x = rng.next() * total;
  let last: K | null = null;
  for (const k in weights) {
    last = k;
    x -= weights[k];
    if (x < 0) return k;
  }
  return last as K;
}

/**
 * Spawns and simulates obstacles, traffic, cows and pickups along the route, and resolves
 * collisions against the player. Everything is placed by route distance + lateral offset.
 */
export class ObstacleManager implements IObstacleManager {
  readonly group = new THREE.Group();

  private level: LevelConfig = getLevelConfig(1);
  /** Spawn layout RNG (deterministic per level). */
  private rng = new Rng(this.level.seed ^ 0x5bd1e995);
  /** Runtime behaviour RNG (lane changes, debris) – kept separate so layout stays reproducible. */
  private aiRng = new Rng(this.level.seed ^ 0x2545f491);

  private readonly entities: Entity[] = [];
  private readonly pickups: Pickup[] = [];
  private readonly entityPool: Entity[] = [];
  private readonly pickupPool: Pickup[] = [];
  private readonly objPool = new Map<string, THREE.Object3D[]>();
  private readonly queryOut: ObstacleInfo[] = [];
  private readonly s1 = makeSample();
  private readonly s2 = makeSample();
  private readonly contact = makeContact();
  private readonly tmpN = new THREE.Vector3();

  private rowCursor = 0;
  private coinCursor = 0;
  private trafficCursor = 0;
  private nitroCursor = 0;
  private time = 0;

  constructor(private readonly track: ITrack) {
    this.group.name = 'obstacles';
    this.resetCursors();
  }

  /* ============================ public API ============================ */

  reset(level: LevelConfig): void {
    this.level = level;
    this.rng = new Rng((level.seed ^ 0x5bd1e995) >>> 0);
    this.aiRng = new Rng((level.seed ^ 0x2545f491) >>> 0);
    for (const e of this.entities) this.releaseEntity(e);
    this.entities.length = 0;
    for (const p of this.pickups) this.releasePickup(p);
    this.pickups.length = 0;
    this.time = 0;
    this.resetCursors();
  }

  query(fromDistance: number, toDistance: number): readonly ObstacleInfo[] {
    const out = this.queryOut;
    out.length = 0;
    for (const e of this.entities) {
      if (e.dead || e.knocked) continue;
      if (e.d >= fromDistance && e.d <= toDistance) out.push(e.info);
    }
    return out;
  }

  clearAround(routeDistance: number, radius: number): void {
    for (const e of this.entities) {
      if (Math.abs(e.d - routeDistance) <= radius) e.dead = true;
    }
    this.compact();
  }

  /** Number of live pickups (coins + nitro), mainly for tests / debug. */
  get pickupCount(): number {
    let n = 0;
    for (const p of this.pickups) if (!p.dead && !p.collected) n++;
    return n;
  }

  /**
   * Place a static obstacle (or a standing cow) directly. Used by the generator and handy for
   * tutorials/tests. `yawOffset` is relative to the route heading.
   */
  spawnObstacle(kind: ObstacleKind, routeDistance: number, lateral: number, yawOffset = 0): ObstacleInfo {
    const cat: Category = kind === 'cow' ? 'cow' : 'static';
    return this.addEntity(kind, cat, routeDistance, lateral, yawOffset).info;
  }

  /**
   * Place a moving vehicle in a lane. Negative lateral = same direction as the route (keep
   * left), positive = oncoming. `speed` is the cruise speed magnitude (m/s).
   */
  spawnVehicle(kind: TrafficKind, routeDistance: number, lateral: number, speed: number): ObstacleInfo {
    const dir: 1 | -1 = lateral < 0 ? 1 : -1;
    const e = this.addEntity(kind, 'traffic', routeDistance, lateral, dir > 0 ? 0 : Math.PI);
    e.dir = dir;
    e.cruise = speed;
    e.speed = speed;
    e.latFrom = lateral;
    e.latTo = lateral;
    e.laneT = 1;
    e.laneTimer = this.aiRng.range(T.laneChangeInterval[0], T.laneChangeInterval[1]);
    this.place(e);
    return e.info;
  }

  /** Place a cow that slowly walks back and forth across the road. */
  spawnWalkingCow(routeDistance: number, lateral: number, dir: 1 | -1): ObstacleInfo {
    const e = this.addEntity('cow', 'cow', routeDistance, lateral, dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    e.cowWalker = true;
    e.cowMoving = true;
    e.cowDir = dir;
    this.updateExtents(e);
    this.place(e);
    return e.info;
  }

  /** Place a coin / nitro canister at a route position (`y` = float height). */
  spawnPickup(kind: PickupKind, routeDistance: number, lateral: number, y: number = T.coinHeight): void {
    const p = this.pickupPool.pop() ?? {
      kind,
      obj: null,
      d: 0,
      lat: 0,
      baseY: 0,
      pos: new THREE.Vector3(),
      phase: 0,
      collected: false,
      ct: 0,
      dead: false,
    };
    p.kind = kind;
    p.d = routeDistance;
    p.lat = lateral;
    p.baseY = y;
    p.phase = (routeDistance * 0.7) % (Math.PI * 2);
    p.collected = false;
    p.ct = 0;
    p.dead = false;
    p.obj = this.acquireObj(`pickup:${kind}`, () => createPickupModel(kind));
    const s = this.track.sample(routeDistance, this.s1);
    p.pos.copy(s.position).addScaledVector(s.right, lateral);
    p.pos.y = y;
    p.obj.position.copy(p.pos);
    p.obj.rotation.y = s.heading;
    this.pickups.push(p);
  }

  update(dt: number, player: IPlayerController, dog: DogState, spawnEnabled: boolean): void {
    if (!(dt >= 0)) return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const ps = player.state;

    if (spawnEnabled) this.generate(ps.routeDistance);

    for (const e of this.entities) {
      if (e.dead) continue;
      e.bounceCd -= dt;
      if (e.knocked) this.updateDebris(e, dt);
      else if (e.cat === 'traffic') this.updateVehicle(e, dt, ps, dog);
      else if (e.cat === 'cow' && e.cowWalker) this.updateCow(e, dt);
    }

    for (const e of this.entities) {
      if (e.dead) continue;
      if (!e.knocked && (!e.placed || e.cat !== 'static')) this.place(e);
      const obj = e.obj;
      if (!obj) continue;
      if (!e.knocked) {
        obj.position.copy(e.pos);
        obj.rotation.y = e.heading;
      }
      const upd = obj.userData.update as ((dt: number, speed: number) => void) | undefined;
      if (typeof upd === 'function') upd(dt, e.cat === 'traffic' ? e.speed : e.cat === 'cow' ? Math.abs(e.latVel) : 0);
    }

    this.updatePickups(dt, player);
    if (!ps.crashed) this.resolvePlayer(player);

    const behind = ps.routeDistance - T.despawnBehind;
    const far = ps.routeDistance + T.despawnAhead;
    for (const e of this.entities) {
      if (e.d < behind || (e.cat === 'traffic' && e.d > far)) e.dead = true;
    }
    for (const p of this.pickups) if (p.d < behind) p.dead = true;
    this.compact();
  }

  /* ======================= entity bookkeeping ======================= */

  private resetCursors(): void {
    const min = T.minSpawnDistance;
    this.rowCursor = min + 10;
    this.coinCursor = min + 2;
    this.trafficCursor = min + 10;
    this.nitroCursor = min + 110;
  }

  private addEntity(kind: ObstacleKind, cat: Category, d: number, lat: number, yawOff: number, variant?: number): Entity {
    const e: Entity = this.entityPool.pop() ?? this.newEntity(kind);
    const size = OBSTACLE_SIZES[kind];
    e.kind = kind;
    e.cat = cat;
    e.d = d;
    e.lat = lat;
    e.yawOff = yawOff;
    e.heading = 0;
    e.vel.set(0, 0, 0);
    e.y = 0;
    e.halfW = size.width / 2;
    e.halfL = size.length / 2;
    e.height = size.height;
    e.boundR = Math.hypot(e.halfW, e.halfL);
    e.solid = DOG_SOLID[kind];
    e.flat = FLAT_KINDS[kind];
    e.hard = HARD_KINDS[kind];
    e.dead = false;
    e.placed = false;
    e.knocked = false;
    e.kt = 0;
    e.used = false;
    e.touching = false;
    e.bounceCd = 0;
    e.nearArmed = false;
    e.nearDone = false;
    e.dir = 1;
    e.cruise = 0;
    e.speed = 0;
    e.latVel = 0;
    e.latFrom = lat;
    e.latTo = lat;
    e.laneT = 1;
    e.laneDur = 2;
    e.laneTimer = 0;
    e.laneCd = 0;
    e.cowWalker = false;
    e.cowMoving = false;
    e.cowDir = 1;
    e.cowTimer = 0;
    const nVariants = MODEL_VARIANTS[kind] ?? 1;
    const v = variant ?? (nVariants > 1 ? this.rng.int(0, nVariants - 1) : 0);
    e.poolKey = `${kind}:${v}`;
    e.obj = this.acquireObj(e.poolKey, () => createObstacleModel(kind, v));
    const info = e.info;
    info.kind = kind;
    info.solid = e.solid;
    info.position = e.pos;
    this.updateExtents(e);
    this.entities.push(e);
    this.place(e);
    return e;
  }

  private newEntity(kind: ObstacleKind): Entity {
    const pos = new THREE.Vector3();
    return {
      kind,
      cat: 'static',
      obj: null,
      poolKey: '',
      d: 0,
      lat: 0,
      yawOff: 0,
      heading: 0,
      pos,
      vel: new THREE.Vector3(),
      y: 0,
      halfW: 0,
      halfL: 0,
      height: 0,
      boundR: 0,
      halfAcross: 0,
      halfAlong: 0,
      solid: false,
      flat: false,
      hard: false,
      info: { kind, position: pos, radius: 0, routeDistance: 0, lateral: 0, solid: false, routeSpeed: 0, lateralSpeed: 0 },
      dead: false,
      placed: false,
      knocked: false,
      kvx: 0,
      kvy: 0,
      kvz: 0,
      spinX: 0,
      spinZ: 0,
      kt: 0,
      used: false,
      touching: false,
      bounceCd: 0,
      nearArmed: false,
      nearDone: false,
      dir: 1,
      cruise: 0,
      speed: 0,
      latVel: 0,
      latFrom: 0,
      latTo: 0,
      laneT: 1,
      laneDur: 2,
      laneTimer: 0,
      laneCd: 0,
      cowWalker: false,
      cowMoving: false,
      cowDir: 1,
      cowTimer: 0,
    };
  }

  private updateExtents(e: Entity): void {
    const c = Math.abs(Math.cos(e.yawOff));
    const s = Math.abs(Math.sin(e.yawOff));
    e.halfAcross = c * e.halfW + s * e.halfL;
    e.halfAlong = c * e.halfL + s * e.halfW;
  }

  /** Compute world pose / velocity from route distance + lateral and refresh the query info. */
  private place(e: Entity): void {
    const s = this.track.sample(e.d, this.s1);
    e.pos.copy(s.position).addScaledVector(s.right, e.lat);
    e.pos.y = e.y;
    if (e.cat === 'traffic') {
      const yaw = Math.atan2(e.latVel, Math.max(e.speed, 2));
      e.heading = e.dir > 0 ? s.heading - yaw : s.heading + Math.PI + yaw;
      e.vel.copy(s.forward).multiplyScalar(e.dir * e.speed).addScaledVector(s.right, e.latVel);
    } else {
      e.heading = s.heading + e.yawOff;
      if (e.cat === 'cow') e.vel.copy(s.right).multiplyScalar(e.latVel);
    }
    e.placed = true;
    const info = e.info;
    info.routeDistance = e.d;
    info.lateral = e.lat;
    info.radius = e.halfAcross;
    info.routeSpeed = e.cat === 'traffic' ? e.dir * e.speed : 0;
    info.lateralSpeed = e.latVel;
  }

  private acquireObj(key: string, make: () => THREE.Object3D): THREE.Object3D {
    let o = this.objPool.get(key)?.pop();
    if (!o) {
      o = make();
      o.userData.baseScale = o.scale.x;
      this.group.add(o);
    }
    o.visible = true;
    o.position.set(0, 0, 0);
    o.rotation.set(0, 0, 0);
    const base = typeof o.userData.baseScale === 'number' ? (o.userData.baseScale as number) : 1;
    o.scale.setScalar(base);
    return o;
  }

  private releaseObj(key: string, o: THREE.Object3D): void {
    o.visible = false;
    let pool = this.objPool.get(key);
    if (!pool) {
      pool = [];
      this.objPool.set(key, pool);
    }
    pool.push(o);
  }

  private releaseEntity(e: Entity): void {
    if (e.obj) this.releaseObj(e.poolKey, e.obj);
    e.obj = null;
    e.dead = true;
    this.entityPool.push(e);
  }

  private releasePickup(p: Pickup): void {
    if (p.obj) this.releaseObj(`pickup:${p.kind}`, p.obj);
    p.obj = null;
    p.dead = true;
    this.pickupPool.push(p);
  }

  private compact(): void {
    let w = 0;
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (e.dead) this.releaseEntity(e);
      else this.entities[w++] = e;
    }
    this.entities.length = w;
    w = 0;
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.dead) this.releasePickup(p);
      else this.pickups[w++] = p;
    }
    this.pickups.length = w;
  }

  /* =========================== generation =========================== */

  private generate(playerD: number): void {
    const genLimit = this.track.generatedDistance - 2;
    const ahead = Math.min(playerD + T.spawnAhead, genLimit);
    // Obstacle rows lead the other streams so coins/traffic can see where obstacles are.
    const rowLimit = Math.min(ahead + 30, genLimit - T.maxPatternLength);
    let guard = 0;
    while (this.rowCursor < rowLimit && guard++ < 400) this.spawnRow();

    const coinLimit = Math.min(ahead, this.rowCursor - (T.coinLineMax * T.coinSpacing + 2));
    guard = 0;
    while (this.coinCursor < coinLimit && guard++ < 400) this.spawnCoinLine();

    const nitroLimit = Math.min(ahead, this.rowCursor - 2);
    guard = 0;
    while (this.nitroCursor < nitroLimit && guard++ < 100) this.spawnNitro();

    const trafficLimit = Math.min(ahead, genLimit - 20);
    guard = 0;
    while (this.trafficCursor < trafficLimit && guard++ < 400) this.spawnTraffic();
  }

  /** No junction area within [d0 - margin, d1 + margin] (plus room for half lengths). */
  private clearOfJunctions(d0: number, d1: number): boolean {
    const from = d0 - T.junctionMargin - 3;
    const to = d1 + T.junctionMargin + 3;
    for (let x = from; x < to; x += 1) {
      if (this.track.sample(x, this.s2).inJunction) return false;
    }
    return !this.track.sample(to, this.s2).inJunction;
  }

  private spawnRow(): void {
    const r = this.rng;
    const L = this.level;
    const d = this.rowCursor;
    const pat: PatternId | 'ramp' = r.chance(L.rampChance) ? 'ramp' : weightedPick(r, PATTERN_WEIGHTS[L.theme]);
    const len = PATTERN_LENGTH[pat];
    if (!this.clearOfJunctions(d, d + len)) {
      this.rowCursor = d + 3;
      return;
    }
    this.placePattern(pat, d);
    const spacing = 100 / Math.max(0.1, L.obstacleDensity);
    this.rowCursor = d + Math.max(len + T.minRowGap, spacing * r.range(0.7, 1.3));
  }

  /**
   * Each pattern blocks at most two ADJACENT lanes with solid obstacles, so the road is
   * always passable. Patterns also never close both lanes of one traffic direction, so
   * traffic can always merge around them instead of jamming into a wall.
   * Cones / puddles / potholes / speed breakers are not blocking.
   */
  private placePattern(pat: PatternId | 'ramp', d: number): void {
    const r = this.rng;
    const edge = ROAD.halfWidth - 1;
    switch (pat) {
      case 'coneLine': {
        const side = r.sign();
        const n = r.int(5, 7);
        const a = side * r.range(5.6, 6.3);
        const b = side * r.range(0.4, 1.4);
        const inward = r.chance(0.6);
        for (let i = 0; i < n; i++) {
          const t = i / (n - 1);
          this.spawnObstacle('cone', d + i * 2.5, inward ? lerp(a, b, t) : lerp(b, a, t));
        }
        break;
      }
      case 'coneDivider': {
        const n = r.int(5, 8);
        const lat = r.pick([0, -3.5, 3.5]);
        for (let i = 0; i < n; i++) this.spawnObstacle('cone', d + i * 3, lat);
        break;
      }
      case 'barrierPair': {
        if (r.chance(0.35)) {
          this.spawnObstacle('barrier', d, LANES[r.int(0, 3)]);
        } else {
          // Centre pair: each direction keeps its outer lane.
          this.spawnObstacle('barrier', d, LANES[1]);
          this.spawnObstacle('barrier', d, LANES[2]);
        }
        break;
      }
      case 'construction': {
        // Outer lane closed: cone taper → roadblock, speed breaker on the other half after it.
        const side = r.sign();
        for (let k = 0; k < 4; k++) this.spawnObstacle('cone', d + k * 2, side * lerp(6.3, 2.8, k / 3));
        this.spawnObstacle('roadblock', d + 7.5, side * (ROAD.halfWidth - 1.6));
        this.spawnObstacle('speedBreaker', d + 16, -side * 3.5);
        break;
      }
      case 'potholes': {
        const n = r.int(2, 3);
        let x = d;
        for (let i = 0; i < n; i++) {
          this.spawnObstacle('pothole', x, r.range(-5.6, 5.6), r.range(0, Math.PI));
          x += r.range(2.5, 4);
        }
        break;
      }
      case 'puddle': {
        const lane = r.int(0, 3);
        this.spawnObstacle('puddle', d, LANES[lane] + r.range(-0.5, 0.5));
        if (r.chance(0.35)) this.spawnObstacle('puddle', d + 4.5, LANES[(lane + 2) % 4] + r.range(-0.5, 0.5));
        break;
      }
      case 'speedBreaker':
        this.spawnObstacle('speedBreaker', d, r.sign() * 3.5);
        break;
      case 'parked': {
        const side = r.sign();
        // Parked on the left facing the route, on the right facing oncoming traffic.
        const yaw = side < 0 ? 0 : Math.PI;
        const n = r.int(1, 2);
        for (let i = 0; i < n; i++) this.spawnObstacle('parkedCar', d + i * 5.6, side * (edge - 0.1), yaw);
        break;
      }
      case 'fruitCart': {
        const side = r.sign();
        this.spawnObstacle('fruitCart', d, side * 6.1, r.chance(0.5) ? 0 : Math.PI);
        if (r.chance(0.5)) this.spawnObstacle('trashBin', d + 2.5, side * 6.3);
        break;
      }
      case 'trashBins': {
        const side = r.sign();
        const n = r.int(1, 3);
        for (let i = 0; i < n; i++) this.spawnObstacle('trashBin', d + i * 1.2, side * 6.3, r.range(-0.4, 0.4));
        break;
      }
      case 'cowStand': {
        if (r.chance(0.25)) {
          // A pair chilling on the centre line.
          this.spawnObstacle('cow', d, LANES[1] + r.range(-0.2, 0.2), r.pick([0, Math.PI]) + r.range(-0.3, 0.3));
          this.spawnObstacle('cow', d + r.range(0, 1), LANES[2] + r.range(-0.2, 0.2), r.pick([0, Math.PI]) + r.range(-0.3, 0.3));
        } else {
          this.spawnObstacle('cow', d, r.range(-5, 5), r.range(-Math.PI, Math.PI));
        }
        break;
      }
      case 'cowCross':
        this.spawnWalkingCow(d, r.range(-T.cowEdge, T.cowEdge), r.sign());
        break;
      case 'crates': {
        const base = LANES[r.int(0, 3)];
        if (r.chance(0.5)) {
          this.spawnObstacle('crate', d, base - 0.55, r.range(-0.3, 0.3));
          this.spawnObstacle('crate', d, base + 0.55, r.range(-0.3, 0.3));
        } else {
          this.spawnObstacle('crate', d, base, r.range(-0.4, 0.4));
        }
        break;
      }
      case 'ramp': {
        const lat = LANES[r.pick([1, 2])];
        for (let k = 0; k < 3; k++) this.spawnPickup('coin', d + k * 3, lat, T.coinHeight);
        this.spawnObstacle('ramp', d + 11, lat);
        // Reward arc over the landing.
        const n = 8;
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          this.spawnPickup('coin', d + 15 + k * 3.5, lat, 1.2 + 3.2 * Math.sin(Math.PI * t));
        }
        break;
      }
    }
  }

  /** Is a pickup at (d, lat) clear of non-flat obstacles and other pickups? */
  private pickupSpotFree(d: number, lat: number): boolean {
    for (const e of this.entities) {
      if (e.dead || e.knocked || e.flat || e.cat === 'traffic' || e.cowWalker) continue;
      if (Math.abs(e.d - d) < e.halfAlong + 1.2 && Math.abs(e.lat - lat) < e.halfAcross + 0.9) return false;
    }
    for (const p of this.pickups) {
      if (p.dead) continue;
      if (Math.abs(p.d - d) < 2 && Math.abs(p.lat - lat) < 1.5) return false;
    }
    return true;
  }

  private coinLat(shape: number, a: number, b: number, k: number, n: number): number {
    if (shape === 0) return a;
    if (shape === 1) return lerp(a, b, 0.5 - 0.5 * Math.cos((k * Math.PI) / 3));
    return lerp(a, b, smoothstep(0, 1, (k - 1) / Math.max(1, n - 3)));
  }

  private spawnCoinLine(): void {
    const r = this.rng;
    const d = this.coinCursor;
    const n = r.int(T.coinLineMin, T.coinLineMax);
    const len = (n - 1) * T.coinSpacing;
    const roll = r.next();
    const shape = roll < 0.6 ? 0 : roll < 0.85 ? 1 : 2; // lane line, zigzag, lane switch
    const startLane = r.int(0, 3);
    const spacing = ((T.avgCoinsPerLine * 100) / Math.max(0.1, this.level.coinDensity)) * r.range(0.75, 1.25);
    this.coinCursor = d + Math.max(len + 6, spacing);
    if (!this.clearOfJunctions(d, d + len)) {
      this.coinCursor = Math.min(this.coinCursor, d + 6);
      return;
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      const lane = (startLane + attempt) % 4;
      const other = lane < 3 ? lane + 1 : lane - 1;
      const a = LANES[lane];
      const b = LANES[other];
      let ok = true;
      for (let k = 0; k < n && ok; k++) ok = this.pickupSpotFree(d + k * T.coinSpacing, this.coinLat(shape, a, b, k, n));
      if (!ok) continue;
      for (let k = 0; k < n; k++) this.spawnPickup('coin', d + k * T.coinSpacing, this.coinLat(shape, a, b, k, n));
      return;
    }
  }

  private spawnNitro(): void {
    const r = this.rng;
    const d = this.nitroCursor;
    if (this.clearOfJunctions(d, d)) {
      const start = r.int(0, 3);
      for (let i = 0; i < 4; i++) {
        const lat = LANES[(start + i) % 4];
        if (this.pickupSpotFree(d, lat)) {
          this.spawnPickup('nitro', d, lat, T.coinHeight);
          this.nitroCursor = d + r.range(T.nitroSpacingMin, T.nitroSpacingMax);
          return;
        }
      }
    }
    this.nitroCursor = d + 8;
  }

  private spawnTraffic(): void {
    const r = this.rng;
    const L = this.level;
    const d = this.trafficCursor;
    this.trafficCursor = d + (100 / Math.max(0.05, L.trafficDensity)) * r.range(0.6, 1.4);
    const kind = weightedPick(r, TRAFFIC_WEIGHTS[L.theme]);
    const dir = r.chance(T.sameDirChance) ? 1 : -1;
    const range = dir > 0 ? T.sameDirSpeed : T.oncomingSpeed;
    const speed = r.range(range[0], range[1]);
    const first = r.int(0, 1);
    const halfL = OBSTACLE_SIZES[kind].length / 2;
    if (d - halfL < T.minSpawnDistance + 3) return;
    if (!this.clearOfJunctions(d - halfL, d + halfL)) return;
    for (let i = 0; i < 2; i++) {
      const lane = dir > 0 ? (first + i) % 2 : 2 + ((first + i) % 2);
      if (this.vehicleSpotFree(kind, d, LANES[lane])) {
        this.spawnVehicle(kind, d, LANES[lane], speed);
        return;
      }
    }
  }

  private vehicleSpotFree(kind: ObstacleKind, d: number, lat: number): boolean {
    const size = OBSTACLE_SIZES[kind];
    const halfL = size.length / 2;
    const halfW = size.width / 2 + 0.5;
    for (const e of this.entities) {
      if (e.dead || e.knocked || e.flat) continue;
      const latA = e.cat === 'traffic' ? Math.min(e.lat, e.latTo) : e.lat;
      const latB = e.cat === 'traffic' ? Math.max(e.lat, e.latTo) : e.lat;
      if (latB + e.halfAcross < lat - halfW || latA - e.halfAcross > lat + halfW) continue;
      const gap = e.cat === 'traffic' ? 10 : 6;
      if (Math.abs(e.d - d) < e.halfAlong + halfL + gap) return false;
    }
    return true;
  }

  /* ============================ traffic ============================ */

  private updateVehicle(e: Entity, dt: number, ps: PlayerState, dog: DogState): void {
    const dir = e.dir;
    const corrLo = Math.min(e.lat, e.latTo) - e.halfW - 0.3;
    const corrHi = Math.max(e.lat, e.latTo) + e.halfW + 0.3;
    const look = 12 + e.speed * 3 + T.followGap;

    // Nearest thing ahead in our corridor: bumper-to-bumper gap minus the wanted spacing.
    let gapMin = Infinity;
    let leaderSpeed = 0;
    let blockedStatic = false;
    for (const o of this.entities) {
      if (o === e || o.dead || o.knocked || o.flat || o.kind === 'cone') continue;
      const ahead = (o.d - e.d) * dir;
      if (ahead <= 0 || ahead > look + o.halfAlong + e.halfL) continue;
      if (o.lat + o.halfAcross < corrLo || o.lat - o.halfAcross > corrHi) continue;
      const isCar = o.cat === 'traffic';
      const g = ahead - o.halfAlong - e.halfL - (isCar ? T.followGap : T.staticStopGap);
      if (g < gapMin) {
        gapMin = g;
        leaderSpeed = isCar && o.dir === dir ? o.speed : 0;
        blockedStatic = !isCar || o.speed < 1;
      }
    }
    // Brake for the biker and the dog too (the dog is never hit).
    const pAhead = (ps.routeDistance - e.d) * dir;
    if (pAhead > 0 && pAhead < look && ps.lateral + 0.6 > corrLo && ps.lateral - 0.6 < corrHi) {
      const g = pAhead - 0.9 - e.halfL - 4;
      if (g < gapMin) {
        gapMin = g;
        leaderSpeed = Math.max(0, ps.speed * dir);
        blockedStatic = false;
      }
    }
    const dAhead = (dog.routeDistance - e.d) * dir;
    if (dAhead > -1 && dAhead < look && dog.lateral + 0.5 > corrLo && dog.lateral - 0.5 < corrHi) {
      const g = dAhead - 0.5 - e.halfL - 3;
      if (g < gapMin) {
        gapMin = g;
        leaderSpeed = Math.max(0, dog.speed * dir);
        blockedStatic = false;
      }
    }

    let target = e.cruise;
    if (gapMin < Infinity) {
      const allowed = gapMin <= 0 ? 0 : leaderSpeed + Math.sqrt(2 * T.comfortDecel * gapMin);
      target = Math.min(target, allowed);
    }
    // Do not run off the generated route (or the route start).
    const room = dir > 0 ? this.track.generatedDistance - 4 - (e.d + e.halfL) : e.d - e.halfL - 2;
    if (room < 30) target = Math.min(target, room <= 0 ? 0 : Math.sqrt(2 * T.comfortDecel * room));
    e.speed = moveTowards(e.speed, target, (target > e.speed ? T.trafficAccel : T.trafficDecel) * dt);

    // Lane changes: overtake slow / blocked leaders, plus occasional random ones.
    e.laneCd -= dt;
    if (e.laneT < 1 && e.latTo !== e.latFrom) {
      // Abort a merge when the dog (never hit!) or the biker is on the side we are merging into.
      const mergeDir = Math.sign(e.latTo - e.lat);
      if (
        this.inMergePath(e, dog.routeDistance, dog.lateral, dog.speed, mergeDir) ||
        this.inMergePath(e, ps.routeDistance, ps.lateral, ps.speed, mergeDir)
      ) {
        e.latTo = e.latFrom;
        e.latFrom = e.lat;
        e.laneT = 0;
        e.laneDur = 1.2;
        e.laneCd = 2;
      }
    }
    if (e.laneT < 1) {
      // Lateral progress follows forward motion; a vehicle stuck half-merged inches across slowly.
      e.laneT = Math.min(1, e.laneT + (dt / e.laneDur) * clamp(e.speed / 4, T.laneCreepFactor, 1));
    } else {
      e.laneTimer -= dt;
      let want = gapMin < Math.max(20, e.speed * 2.5 + 6) && (blockedStatic || leaderSpeed < e.cruise * 0.7);
      if (e.laneTimer <= 0) {
        e.laneTimer = this.aiRng.range(T.laneChangeInterval[0], T.laneChangeInterval[1]);
        if (this.aiRng.chance(T.laneChangeChance)) want = true;
      }
      // Real vehicles steer out while rolling; a stopped one waits in the queue.
      if (want && e.laneCd <= 0 && e.speed > T.laneChangeMinSpeed) {
        const other = dir > 0 ? (e.latTo < -3.5 ? LANES[1] : LANES[0]) : e.latTo > 3.5 ? LANES[2] : LANES[3];
        if (this.laneFree(e, other, ps, dog)) {
          e.latFrom = e.lat;
          e.latTo = other;
          e.laneT = 0;
          e.laneDur = this.aiRng.range(T.laneChangeTime[0], T.laneChangeTime[1]);
        } else {
          e.laneCd = 0.7;
        }
      }
    }
    const newLat = lerp(e.latFrom, e.latTo, smoothstep(0, 1, e.laneT));
    e.latVel = (newLat - e.lat) / Math.max(dt, 1e-4);
    e.lat = newLat;
    e.d += dir * e.speed * dt;

    // Cones in the way get knocked flying.
    if (e.speed > 1) {
      for (const o of this.entities) {
        if (o.kind !== 'cone' || o.dead || o.knocked) continue;
        if (Math.abs(o.d - e.d) < e.halfL + 0.4 && Math.abs(o.lat - e.lat) < e.halfW + 0.25) {
          this.knock(o, e.pos.x, e.pos.z, e.heading, e.speed, 0.8);
        }
      }
    }
  }

  /** Seconds of closing motion considered when merging near the dog / biker. */
  private closingWindow(e: Entity, speed: number, seconds: number): number {
    return Math.abs(e.dir * e.speed - speed) * seconds;
  }

  private inMergePath(e: Entity, d: number, lat: number, speed: number, mergeDir: number): boolean {
    if (Math.abs(d - e.d) > e.halfL + 3 + this.closingWindow(e, speed, 1)) return false;
    const side = lat - e.lat;
    return side * mergeDir > 0 && Math.abs(side) < e.halfW + 0.45 + Math.abs(e.latTo - e.lat) + 0.3;
  }

  private laneFree(e: Entity, lat: number, ps: PlayerState, dog: DogState): boolean {
    const lo = lat - e.halfW - 0.3;
    const hi = lat + e.halfW + 0.3;
    for (const o of this.entities) {
      if (o === e || o.dead || o.knocked || o.flat) continue;
      const latA = o.cat === 'traffic' ? Math.min(o.lat, o.latTo) : o.lat;
      const latB = o.cat === 'traffic' ? Math.max(o.lat, o.latTo) : o.lat;
      if (latB + o.halfAcross < lo || latA - o.halfAcross > hi) continue;
      const rel = (o.d - e.d) * e.dir;
      const reach = o.halfAlong + e.halfL;
      if (o.cat === 'traffic') {
        if (rel > -(reach + 10) && rel < reach + 14) return false;
      } else if (rel > -(reach + 2) && rel < reach + 30) {
        return false;
      }
    }
    const pWin = e.halfL + 12 + this.closingWindow(e, ps.speed, 1.5);
    if (ps.lateral > lo - 0.6 && ps.lateral < hi + 0.6 && Math.abs(ps.routeDistance - e.d) < pWin) return false;
    const dWin = e.halfL + 12 + this.closingWindow(e, dog.speed, 1.5);
    if (dog.lateral > lo - 0.5 && dog.lateral < hi + 0.5 && Math.abs(dog.routeDistance - e.d) < dWin) return false;
    return true;
  }

  /* ============================== cows ============================== */

  private updateCow(e: Entity, dt: number): void {
    e.latVel = 0;
    if (e.cowMoving) {
      const targetYaw = e.cowDir > 0 ? -Math.PI / 2 : Math.PI / 2;
      e.yawOff = dampAngle(e.yawOff, targetYaw, 4, dt);
      this.updateExtents(e);
      if (Math.abs(angleDelta(e.yawOff, targetYaw)) < 0.35 && !this.cowPathBlocked(e)) {
        e.latVel = e.cowDir * T.cowWalkSpeed;
        e.lat += e.latVel * dt;
      }
      if (e.cowDir * e.lat >= T.cowEdge) {
        e.lat = e.cowDir * T.cowEdge;
        e.cowMoving = false;
        e.cowTimer = this.aiRng.range(T.cowPause[0], T.cowPause[1]);
      }
    } else {
      e.cowTimer -= dt;
      if (e.cowTimer <= 0) {
        e.cowDir = e.cowDir > 0 ? -1 : 1;
        e.cowMoving = true;
      }
    }
  }

  /** A cow waits instead of walking into the side of a vehicle. */
  private cowPathBlocked(e: Entity): boolean {
    const front = e.lat + e.cowDir * (e.halfAcross + 0.6);
    for (const o of this.entities) {
      if (o.cat !== 'traffic' || o.dead) continue;
      if (Math.abs(o.d - e.d) > o.halfL + e.halfAlong + 0.5) continue;
      if (Math.abs(o.lat - front) < o.halfW + 0.3) return true;
    }
    return false;
  }

  /* ========================= knocked props ========================= */

  /** Send a prop flying away from a hitter at (x, z) moving along `heading` at `speed`. */
  private knock(e: Entity, x: number, z: number, heading: number, speed: number, strength: number): void {
    e.knocked = true;
    e.kt = 0;
    const sp = Math.max(4, Math.abs(speed));
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    let ax = e.pos.x - x;
    let az = e.pos.z - z;
    const al = Math.hypot(ax, az) || 1;
    ax /= al;
    az /= al;
    let dx = fx * 0.7 + ax * 0.6;
    let dz = fz * 0.7 + az * 0.6;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    const h = sp * 0.55 * strength + 1;
    e.kvx = dx * h + this.aiRng.range(-1.5, 1.5);
    e.kvz = dz * h + this.aiRng.range(-1.5, 1.5);
    e.kvy = (3 + sp * 0.15) * strength + 1;
    e.spinX = this.aiRng.range(-12, 12) * strength;
    e.spinZ = this.aiRng.range(-12, 12) * strength;
  }

  private updateDebris(e: Entity, dt: number): void {
    e.kt += dt;
    e.kvy -= T.debrisGravity * dt;
    e.y += e.kvy * dt;
    e.pos.x += e.kvx * dt;
    e.pos.z += e.kvz * dt;
    if (e.y < 0) {
      e.y = 0;
      if (e.kvy < -2) {
        e.kvy = -e.kvy * 0.3;
        e.kvx *= 0.5;
        e.kvz *= 0.5;
        e.spinX *= 0.5;
        e.spinZ *= 0.5;
      } else {
        e.kvy = 0;
        const f = Math.exp(-6 * dt);
        e.kvx *= f;
        e.kvz *= f;
        e.spinX *= f;
        e.spinZ *= f;
      }
    }
    e.pos.y = e.y;
    const obj = e.obj;
    if (obj) {
      obj.position.copy(e.pos);
      obj.rotation.x += e.spinX * dt;
      obj.rotation.z += e.spinZ * dt;
    }
    if (e.kt > T.debrisLifetime) e.dead = true;
  }

  /* ============================ pickups ============================ */

  private updatePickups(dt: number, player: IPlayerController): void {
    const ps = player.state;
    const R = T.collectRadius;
    const riderY = ps.position.y + T.riderCentreHeight;
    for (const p of this.pickups) {
      if (p.dead) continue;
      const obj = p.obj;
      if (p.collected) {
        p.ct += dt;
        const k = p.ct / 0.25;
        if (obj) {
          obj.position.y = p.pos.y + p.ct * 6;
          const base = typeof obj.userData.baseScale === 'number' ? (obj.userData.baseScale as number) : 1;
          obj.scale.setScalar(base * Math.max(0.05, 1 - k));
          obj.rotation.y += T.coinSpinSpeed * 4 * dt;
        }
        if (k >= 1) p.dead = true;
        continue;
      }
      if (obj) {
        obj.rotation.y += T.coinSpinSpeed * dt;
        obj.position.y = p.baseY + Math.sin(this.time * 3 + p.phase) * 0.08;
        const upd = obj.userData.update as ((dt: number, speed: number) => void) | undefined;
        if (typeof upd === 'function') upd(dt, 0);
      }
      if (ps.crashed || Math.abs(p.d - ps.routeDistance) > 8) continue;
      const dx = p.pos.x - ps.position.x;
      const dz = p.pos.z - ps.position.z;
      // The rider is treated as a vertical segment of ±0.6 m around its centre.
      const dy = Math.max(0, Math.abs(p.baseY - riderY) - 0.6);
      if (dx * dx + dz * dz + dy * dy > R * R) continue;
      p.collected = true;
      p.ct = 0;
      if (p.kind === 'coin') {
        events.emit({ type: 'coin', value: 1 });
      } else {
        events.emit({ type: 'nitroPickup' });
        player.addNitro(T.nitroAmount);
      }
    }
  }

  /* =========================== collisions =========================== */

  private resolvePlayer(player: IPlayerController): void {
    const ps = player.state;
    const fx = Math.sin(ps.heading);
    const fz = Math.cos(ps.heading);
    const half = T.playerLength / 2 - T.playerRadius;
    const px = ps.position.x;
    const pz = ps.position.z;
    const ax = px + fx * half;
    const az = pz + fz * half;
    const bx = px - fx * half;
    const bz = pz - fz * half;
    const speed = Math.abs(ps.speed);
    const c = this.contact;

    for (const e of this.entities) {
      if (e.dead || e.knocked) continue;
      const isCar = e.cat === 'traffic';
      if (Math.abs(e.d - ps.routeDistance) > e.boundR + 15) {
        this.finishNearMiss(e);
        e.touching = false;
        continue;
      }
      const dx = e.pos.x - px;
      const dz = e.pos.z - pz;
      const lim = e.boundR + 3.5;
      if (dx * dx + dz * dz > lim * lim) {
        this.finishNearMiss(e);
        e.touching = false;
        continue;
      }
      capsuleVsObb(ax, az, bx, bz, T.playerRadius, e.pos.x, e.pos.z, e.heading, e.halfW, e.halfL, c);
      const above = ps.airborne && ps.position.y > e.height;

      if (isCar && !e.nearDone) {
        if (c.hit && !above) {
          e.nearDone = true;
          e.nearArmed = false;
        } else if (!above && c.distance < T.nearMissClearance && speed > T.nearMissMinSpeed) {
          e.nearArmed = true;
        } else if (e.nearArmed && c.distance > T.nearMissClearance + 0.6) {
          this.finishNearMiss(e);
        }
      }

      if (!c.hit || above) {
        e.touching = false;
        continue;
      }
      this.applyHit(e, player, speed);
      e.touching = true;
      if (ps.crashed) break;
    }
  }

  private finishNearMiss(e: Entity): void {
    if (e.nearArmed && !e.nearDone) {
      e.nearDone = true;
      e.nearArmed = false;
      events.emit({ type: 'nearMiss' });
    }
  }

  private applyHit(e: Entity, player: IPlayerController, speed: number): void {
    const ps = player.state;
    const c = this.contact;
    const n = this.tmpN.set(c.nx, 0, c.nz);
    switch (e.kind) {
      case 'cone':
        this.knock(e, ps.position.x, ps.position.z, ps.heading, ps.speed, 1);
        player.slowDown(T.coneSlowDown);
        events.emit({ type: 'coneHit' });
        return;
      case 'trashBin':
      case 'crate':
        this.knock(e, ps.position.x, ps.position.z, ps.heading, ps.speed, 0.6);
        player.slowDown(T.knockSlowDown);
        return;
      case 'puddle':
        if (!e.used) {
          e.used = true;
          player.slip(T.puddleSlip);
        }
        return;
      case 'pothole':
        if (!e.touching) player.bump(T.potholeBump);
        return;
      case 'speedBreaker':
        if (!e.touching && speed > T.speedBreakerMinSpeed) player.bump(T.speedBreakerBump);
        return;
      case 'ramp': {
        if (e.used || ps.airborne) return;
        const diff = Math.abs(angleDelta(e.heading, ps.heading));
        if (diff < T.rampMaxHeadingDiff && ps.speed > 2) {
          e.used = true;
          player.launch(T.rampBaseLaunch + ps.speed * T.rampSpeedLaunch);
        } else if (e.bounceCd <= 0 && !ps.invulnerable) {
          player.bounce(n, 0.3);
          e.bounceCd = T.bounceCooldown;
        }
        return;
      }
      default: {
        if (!e.hard || ps.invulnerable) return;
        const rvx = ps.velocity.x - e.vel.x;
        const rvz = ps.velocity.z - e.vel.z;
        const closing = -(rvx * c.nx + rvz * c.nz);
        if (closing > T.crashSpeed) {
          e.nearDone = true;
          player.crash(n);
        } else if (e.bounceCd <= 0) {
          player.bounce(n, T.bounceSpeedLoss);
          e.bounceCd = T.bounceCooldown;
        }
      }
    }
  }
}
