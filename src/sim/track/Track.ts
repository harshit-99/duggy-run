import * as THREE from 'three';
import type {
  ConstrainResult,
  ITrack,
  JunctionInfo,
  LevelConfig,
  RoadPolyline,
  RouteProjection,
  RouteSample,
  ThemeId,
  TurnDir,
} from '../../core/contracts';
import { clamp } from '../../core/math';
import { Rng } from '../../core/rng';
import { ROAD } from '../../core/sizes';
import {
  closestOnWall,
  insideRect,
  insideTube,
  makeArc,
  makeLine,
  makeRect,
  newProjection,
  newWallHit,
  pointWall,
  primEval,
  primWall,
  projectPrim,
  segWall,
  type Prim,
  type Rect,
  type Wall,
  type WallHit,
  type XZH,
  WallType,
} from './geom';
import type {
  Bounds,
  DeadEnd,
  JunctionData,
  JunctionSide,
  PieceKind,
  PieceSamples,
  StubData,
  TrackPiece,
} from './types';
import { OverlapValidator } from './validator';

export type { TrackPiece, PieceKind, PieceSamples, JunctionData, JunctionSide, StubData, DeadEnd, Bounds } from './types';

const HW = ROAD.halfWidth;
const HALF_PI = Math.PI / 2;
const DEG = Math.PI / 180;
/** Allowed heading range (relative to the initial heading 0), with float tolerance. */
const MAX_HEADING = HALF_PI + 1e-6;

const START_LENGTH = 160;
const SAMPLE_STEP = 1;
const POLY_STEP = 4;
const VALIDATE_STEP = 2;
/** Minimum centre-line distance between unrelated roads (leaves room for sidewalks + buildings). */
const MIN_ROAD_SPACING = 52;
const GRAPH_FACTOR = 1.6;
/** Free straight corridor required after every new piece, so generation never paints itself into a corner. */
const PROBE_LENGTH = 44;
const MAX_ATTEMPTS = 40;
/** Walls only push points that are in front of them or at most this far behind (m). */
const MAX_BEHIND = 2;

interface JunctionDraft {
  turn: TurnDir;
  exits: TurnDir[];
  stubLengths: Partial<Record<TurnDir, number>>;
}

interface Draft {
  kind: PieceKind;
  prims: Prim[];
  junction: JunctionDraft | null;
  /** Validation points (flat x, z, d, off); entries from `probeStart` on are the look-ahead probe. */
  points: number[];
  probeStart: number;
  endX: number;
  endZ: number;
  endH: number;
}

type PieceListener = (piece: TrackPiece) => void;

const SIDE_OFFSET: Record<TurnDir, number> = { left: HALF_PI, straight: 0, right: -HALF_PI };

function snapHeading(h: number): number {
  if (Math.abs(h) < 1e-6) return 0;
  if (Math.abs(h - HALF_PI) < 1e-6) return HALF_PI;
  if (Math.abs(h + HALF_PI) < 1e-6) return -HALF_PI;
  return h;
}

export function newRouteSample(): RouteSample {
  return {
    distance: 0,
    position: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, 1),
    right: new THREE.Vector3(-1, 0, 0),
    heading: 0,
    halfWidth: HW,
    curvature: 0,
    inJunction: false,
  };
}

export function newRouteProjection(): RouteProjection {
  return { distance: 0, lateral: 0, sample: newRouteSample() };
}

export function newConstrainResult(): ConstrainResult {
  return { hit: false, normal: new THREE.Vector3(), penetration: 0 };
}

/**
 * Procedural, seeded route made of straights, curves, S-bends and junctions.
 * Route distance 0 is the closed back end at the world origin, heading +Z.
 */
export class Track implements ITrack {
  readonly level: LevelConfig;
  readonly seed: number;
  readonly theme: ThemeId;

  private readonly rng: Rng;
  private readonly live: TrackPiece[] = [];
  private readonly validator = new OverlapValidator(MIN_ROAD_SPACING, MIN_ROAD_SPACING, GRAPH_FACTOR);
  private readonly addedListeners = new Set<PieceListener>();
  private readonly removedListeners = new Set<PieceListener>();
  private cursor = { x: 0, z: 0, h: 0, d: 0 };
  private nextId = 1;
  private pieceCount = 0;
  private lastKind: PieceKind | null = null;
  private polylines: RoadPolyline[] | null = null;
  private forced = 0;

  // scratch
  private readonly xzh: XZH = { x: 0, z: 0, h: 0 };
  private readonly proj = newProjection();
  private readonly hit: WallHit = newWallHit();
  private readonly near: TrackPiece[] = [];
  private readonly wallScratch: Wall[] = [];

  constructor(level: LevelConfig) {
    this.level = level;
    this.seed = level.seed;
    this.theme = level.theme;
    this.rng = new Rng(level.seed);
    this.update(0, START_LENGTH + 120);
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */

  get generatedDistance(): number {
    return this.cursor.d;
  }

  /** Pieces committed through the last-resort path despite failing validation (should stay 0). */
  get forcedPieces(): number {
    return this.forced;
  }

  /** Route distance where the first live piece starts. */
  get liveStart(): number {
    return this.live.length ? this.live[0].start : 0;
  }

  /** Live pieces ordered by route distance. */
  get pieces(): readonly TrackPiece[] {
    return this.live;
  }

  /** Subscribe to newly generated pieces. Returns an unsubscribe function. */
  onPieceAdded(cb: PieceListener): () => void {
    this.addedListeners.add(cb);
    return () => this.addedListeners.delete(cb);
  }

  /** Subscribe to released pieces. Returns an unsubscribe function. */
  onPieceRemoved(cb: PieceListener): () => void {
    this.removedListeners.add(cb);
    return () => this.removedListeners.delete(cb);
  }

  update(behind: number, ahead: number): void {
    while (this.cursor.d < ahead) this.generateNext();
    while (this.live.length > 1 && this.live[0].end < behind) {
      const p = this.live.shift()!;
      this.polylines = null;
      for (const cb of this.removedListeners) cb(p);
    }
  }

  sample(distance: number, out: RouteSample = newRouteSample()): RouteSample {
    const first = this.live[0];
    const last = this.live[this.live.length - 1];
    const d = clamp(Number.isFinite(distance) ? distance : first.start, first.start, last.end);
    const piece = this.live[this.pieceIndex(d)];
    let prim = piece.prims[0];
    for (let i = 1; i < piece.prims.length; i++) if (piece.prims[i].s0 <= d) prim = piece.prims[i];
    const e = primEval(prim, clamp(d - prim.s0, 0, prim.len), this.xzh);
    return this.fillSample(out, d, e.x, e.z, e.h, prim.k, piece.kind === 'junction');
  }

  project(pos: THREE.Vector3, hintDistance: number, out: RouteProjection = newRouteProjection()): RouteProjection {
    const x = pos.x;
    const z = pos.z;
    const n = this.live.length;
    const hint = clamp(Number.isFinite(hintDistance) ? hintDistance : this.liveStart, this.liveStart, this.cursor.d);
    const h0 = this.pieceIndex(hint);
    let best = Infinity;
    let bestPrim: Prim | null = null;
    let bestS = 0;
    let bestLat = 0;
    let bestJunction = false;
    for (let k = 0; k < n; k++) {
      const piece = this.live[k === 0 ? h0 : k <= h0 ? k - 1 : k];
      const b = piece.routeBounds;
      const dx = x - b.x;
      const dz = z - b.z;
      const gap = Math.sqrt(dx * dx + dz * dz) - b.r;
      if (gap > 0 && gap * gap >= best) continue;
      for (const prim of piece.prims) {
        const r = projectPrim(prim, x, z, this.proj);
        if (r.d2 < best - 1e-9) {
          best = r.d2;
          bestPrim = prim;
          bestS = r.s;
          bestLat = r.lat;
          bestJunction = piece.kind === 'junction';
        }
      }
    }
    const prim = bestPrim!;
    const e = primEval(prim, bestS, this.xzh);
    out.distance = prim.s0 + bestS;
    out.lateral = bestLat;
    this.fillSample(out.sample, out.distance, e.x, e.z, e.h, prim.k, bestJunction);
    return out;
  }

  constrain(
    pos: THREE.Vector3,
    radius: number,
    _hintDistance: number,
    out: ConstrainResult = newConstrainResult(),
  ): ConstrainResult {
    const x0 = pos.x;
    const z0 = pos.z;
    let x = x0;
    let z = z0;
    let lastNx = 0;
    let lastNz = 0;
    out.hit = false;
    out.penetration = 0;
    if (!this.live.length) return out;

    let near = this.collectNear(x, z, radius + 1);
    let inside = false;
    for (const p of near) {
      if (this.insidePiece(p, x, z, 1e-6)) {
        inside = true;
        break;
      }
    }

    if (!inside) {
      // Outside the drivable area (tunnelled or spawned off-road): snap to the nearest boundary point.
      const walls = this.collectWalls(this.live);
      let best = Infinity;
      let qx = x;
      let qz = z;
      let nx = 0;
      let nz = 0;
      for (const w of walls) {
        const h = closestOnWall(w, x, z, this.hit);
        if (h.d2 < best) {
          best = h.d2;
          qx = h.qx;
          qz = h.qz;
          nx = h.nx;
          nz = h.nz;
        }
      }
      if (best === Infinity) return out;
      const d = Math.sqrt(best);
      if (d > 1e-9) {
        nx = (qx - x) / d;
        nz = (qz - z) / d;
      }
      x = qx + nx * 1e-4;
      z = qz + nz * 1e-4;
      lastNx = nx;
      lastNz = nz;
      near = this.collectNear(x, z, radius + 1);
    }

    const walls = this.collectWalls(near);
    const r2 = radius * radius;
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      for (const w of walls) {
        const h = closestOnWall(w, x, z, this.hit);
        let nx = h.nx;
        let nz = h.nz;
        let push: number;
        if (w.type === WallType.Point) {
          if (h.d2 >= r2) continue;
          const d = Math.sqrt(h.d2);
          if (d > 1e-6) {
            nx = (x - h.qx) / d;
            nz = (z - h.qz) / d;
          }
          push = radius - d;
        } else {
          if (!h.within) continue;
          const sd = (x - h.qx) * nx + (z - h.qz) * nz;
          if (sd >= radius || sd < -MAX_BEHIND) continue;
          push = radius - sd;
        }
        if (push <= 1e-9) continue;
        x += nx * push;
        z += nz * push;
        lastNx = nx;
        lastNz = nz;
        moved = true;
      }
      if (!moved) break;
    }

    const dx = x - x0;
    const dz = z - z0;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len > 1e-7) {
      out.hit = true;
      out.penetration = len;
      out.normal.set(dx / len, 0, dz / len);
      pos.x = x;
      pos.z = z;
    } else if (lastNx !== 0 || lastNz !== 0) {
      out.normal.set(lastNx, 0, lastNz);
    }
    return out;
  }

  isOnRoad(x: number, z: number, margin = 0): boolean {
    for (const p of this.live) {
      const b = p.bounds;
      const dx = x - b.x;
      const dz = z - b.z;
      const r = b.r + margin;
      if (dx * dx + dz * dz > r * r) continue;
      if (this.insidePiece(p, x, z, margin)) return true;
    }
    return false;
  }

  getJunctions(fromDistance: number, toDistance: number): JunctionInfo[] {
    const out: JunctionInfo[] = [];
    for (const p of this.live) {
      if (p.end < fromDistance) continue;
      if (p.start > toDistance) break;
      const j = p.junction;
      if (j && j.info.distance >= fromDistance && j.info.distance <= toDistance) out.push(j.info);
    }
    return out;
  }

  getPolylines(): readonly RoadPolyline[] {
    if (this.polylines) return this.polylines;
    const list: RoadPolyline[] = [];
    for (const p of this.live) {
      const s = p.samples;
      const stride = Math.max(1, Math.round(POLY_STEP / (s.distance[1] - s.distance[0])));
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < s.count; i += stride) pts.push(new THREE.Vector3(s.x[i], 0, s.z[i]));
      if ((s.count - 1) % stride !== 0) pts.push(new THREE.Vector3(s.x[s.count - 1], 0, s.z[s.count - 1]));
      list.push({ id: p.id * 8, kind: 'route', points: pts, halfWidth: p.halfWidth });
      if (p.junction) {
        list.push({ id: p.id * 8 + 1, kind: 'junction', points: p.junction.corners, halfWidth: p.halfWidth });
      }
      for (const st of p.stubs) list.push({ id: st.id, kind: 'stub', points: [st.start, st.end], halfWidth: st.halfWidth });
    }
    this.polylines = list;
    return list;
  }

  /* ------------------------------------------------------------------ */
  /* Queries helpers                                                     */
  /* ------------------------------------------------------------------ */

  /** Index of the live piece containing route distance `d` (clamped). */
  private pieceIndex(d: number): number {
    const live = this.live;
    let lo = 0;
    let hi = live.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (live[mid].start <= d) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  private fillSample(out: RouteSample, d: number, x: number, z: number, h: number, k: number, junction: boolean) {
    const s = Math.sin(h);
    const c = Math.cos(h);
    out.distance = d;
    out.position.set(x, 0, z);
    out.forward.set(s, 0, c);
    out.right.set(-c, 0, s);
    out.heading = h;
    out.halfWidth = HW;
    out.curvature = k;
    out.inJunction = junction;
    return out;
  }

  private collectNear(x: number, z: number, margin: number): TrackPiece[] {
    const near = this.near;
    near.length = 0;
    for (const p of this.live) {
      const b = p.bounds;
      const dx = x - b.x;
      const dz = z - b.z;
      const r = b.r + margin;
      if (dx * dx + dz * dz <= r * r) near.push(p);
    }
    return near;
  }

  private insidePiece(p: TrackPiece, x: number, z: number, margin: number): boolean {
    for (const t of p.tubes) if (insideTube(t, p.halfWidth, x, z, margin)) return true;
    for (const r of p.rects) if (insideRect(r, x, z, margin)) return true;
    return false;
  }

  /** Static walls of `pieces` plus the caps closing the live range. Reuses a scratch array. */
  private collectWalls(pieces: readonly TrackPiece[]): Wall[] {
    const out = this.wallScratch;
    out.length = 0;
    const first = this.live[0];
    const last = this.live[this.live.length - 1];
    for (const p of pieces) {
      for (const w of p.walls) out.push(w);
      if (p === first && p.start > 0) out.push(p.startCap);
      if (p === last) out.push(p.endCap);
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Generation                                                          */
  /* ------------------------------------------------------------------ */

  private generateNext(): void {
    if (this.pieceCount === 0) {
      this.commit(this.draft('start', [[START_LENGTH, 0]], null));
      return;
    }
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const d = this.randomDraft(attempt);
      if (d && this.accept(d)) {
        this.commit(d);
        return;
      }
    }
    for (const d of this.fallbackDrafts()) {
      if (this.accept(d)) {
        this.commit(d);
        return;
      }
    }
    this.forced++;
    this.commit(this.draft('straight', [[40, 0]], null));
  }

  private randomDraft(attempt: number): Draft | null {
    const { rng, level } = this;
    const highway = this.theme === 'highway';
    if (this.lastKind !== 'junction' && rng.chance(level.junctionChance)) return this.junctionDraft();
    if (rng.chance(level.curveChance)) {
      // S-bends keep the heading, so prefer them while aligned with the grid (allows 4-way junctions).
      const sBendChance = Math.abs(this.cursor.h) < 1e-6 ? 0.5 : 0.25;
      return rng.chance(sBendChance) ? this.sBendDraft() : this.curveDraft();
    }
    let len = highway ? rng.range(90, 200) : rng.range(40, 110);
    if (attempt > 15) len = 40;
    return this.draft('straight', [[len, 0]], null);
  }

  private curveDraft(): Draft | null {
    const { rng } = this;
    const highway = this.theme === 'highway';
    const h = this.cursor.h;
    const minA = (highway ? 12 : 20) * DEG;
    const maxA = (highway ? 40 : 75) * DEG;
    const R = highway ? rng.range(150, 300) : rng.range(45, 140);
    let A = rng.range(minA, maxA);
    // +1 = right (heading decreases), -1 = left.
    const toward: 1 | -1 = h > 0 ? 1 : -1;
    let dir: 1 | -1 =
      Math.abs(h) < 1e-6 ? rng.sign() : rng.chance(0.6 + (0.35 * Math.abs(h)) / HALF_PI) ? toward : (-toward as 1 | -1);
    let room = dir === 1 ? h + HALF_PI : HALF_PI - h;
    if (room < minA) {
      dir = -dir as 1 | -1;
      room = dir === 1 ? h + HALF_PI : HALF_PI - h;
    }
    if (room < minA) return null;
    A = Math.min(A, room);
    if (dir === toward && Math.abs(h) > 1e-6) {
      // Often straighten back onto the grid so 4-way junctions become possible.
      if (Math.abs(h) >= minA && Math.abs(h) <= maxA && rng.chance(0.75)) A = Math.abs(h);
      else if (Math.abs(Math.abs(h) - A) < 8 * DEG) A = Math.abs(h);
    } else if (room - A < 8 * DEG) {
      A = room;
    }
    return this.draft('curve', [[R * A, dir / R]], null);
  }

  private sBendDraft(): Draft | null {
    const { rng } = this;
    const highway = this.theme === 'highway';
    const h = this.cursor.h;
    const R = highway ? rng.range(160, 320) : rng.range(45, 100);
    const A = (highway ? rng.range(8, 18) : rng.range(18, 40)) * DEG;
    let dir = rng.sign();
    const roomFor = (d: number) => (d === 1 ? h + HALF_PI : HALF_PI - h);
    if (roomFor(dir) < A) dir = -dir as 1 | -1;
    if (roomFor(dir) < A) return null;
    return this.draft(
      'sbend',
      [
        [R * A, dir / R],
        [R * A, -dir / R],
      ],
      null,
    );
  }

  private junctionDraft(): Draft {
    const { rng } = this;
    const h = this.cursor.h;
    const leftOk = h + HALF_PI <= MAX_HEADING;
    const rightOk = h - HALF_PI >= -MAX_HEADING;
    let exits: TurnDir[];
    if (leftOk && rightOk) {
      const r = rng.next();
      if (r < 0.45) exits = ['left', 'straight', 'right'];
      else if (r < 0.65) exits = ['left', 'right'];
      else exits = rng.chance(0.5) ? ['left', 'straight'] : ['straight', 'right'];
    } else {
      exits = leftOk ? ['left', 'straight'] : ['straight', 'right'];
    }
    const turn = rng.pick(exits);
    const stubLengths: Partial<Record<TurnDir, number>> = {};
    for (const e of exits) if (e !== turn) stubLengths[e] = rng.range(25, 45);
    const spec: [number, number] =
      turn === 'straight' ? [2 * HW, 0] : [HALF_PI * HW, turn === 'left' ? -1 / HW : 1 / HW];
    return this.draft('junction', [spec], { turn, exits, stubLengths });
  }

  private fallbackDrafts(): Draft[] {
    const h = this.cursor.h;
    const out: Draft[] = [this.draft('straight', [[40, 0]], null)];
    const toward = h > 0 ? 1 : -1;
    for (const A of [30 * DEG, 60 * DEG, 20 * DEG]) {
      for (const dir of [toward, -toward]) {
        const room = dir === 1 ? h + HALF_PI : HALF_PI - h;
        if (room >= A) out.push(this.draft('curve', [[70 * A, dir / 70]], null));
      }
    }
    return out;
  }

  /** Build a draft from [length, curvature] specs starting at the cursor. */
  private draft(kind: PieceKind, specs: Array<[number, number]>, junction: JunctionDraft | null): Draft {
    let { x, z, h, d } = this.cursor;
    const prims: Prim[] = [];
    const points: number[] = [];
    const e = this.xzh;
    for (const [len, k] of specs) {
      const p = k === 0 ? makeLine(d, x, z, h, len) : makeArc(d, x, z, h, len, k);
      prims.push(p);
      const n = Math.max(1, Math.ceil(len / VALIDATE_STEP));
      for (let i = prims.length === 1 ? 0 : 1; i <= n; i++) {
        primEval(p, (len * i) / n, e);
        points.push(e.x, e.z, d + (len * i) / n, 0);
      }
      primEval(p, len, e);
      x = e.x;
      z = e.z;
      h = snapHeading(e.h);
      d += len;
    }
    if (junction) {
      const start = prims[0];
      const cx = start.x0 + Math.sin(start.h0) * HW;
      const cz = start.z0 + Math.cos(start.h0) * HW;
      const dj = start.s0 + start.len / 2;
      for (const side of junction.exits) {
        const L = junction.stubLengths[side];
        if (L === undefined) continue;
        const hs = start.h0 + SIDE_OFFSET[side];
        const fx = Math.sin(hs);
        const fz = Math.cos(hs);
        const n = Math.ceil(L / VALIDATE_STEP);
        for (let i = 0; i <= n; i++) {
          const o = HW + (L * i) / n;
          points.push(cx + fx * o, cz + fz * o, dj, o);
        }
      }
    }
    const probeStart = points.length;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    for (let t = VALIDATE_STEP; t <= PROBE_LENGTH; t += VALIDATE_STEP) points.push(x + fx * t, z + fz * t, d + t, 0);
    return { kind, prims, junction, points, probeStart, endX: x, endZ: z, endH: h };
  }

  private accept(d: Draft): boolean {
    for (const p of d.prims) {
      if (Math.abs(p.h0) > MAX_HEADING) return false;
      if (Math.abs(p.h0 - p.k * p.len) > MAX_HEADING) return false;
    }
    return !this.validator.conflicts(d.points);
  }

  private commit(d: Draft): void {
    const piece = this.buildPiece(d);
    this.validator.add(d.points.slice(0, d.probeStart));
    this.cursor = { x: d.endX, z: d.endZ, h: d.endH, d: piece.end };
    this.live.push(piece);
    this.pieceCount++;
    this.lastKind = d.kind;
    this.polylines = null;
    for (const cb of this.addedListeners) cb(piece);
  }

  private buildPiece(d: Draft): TrackPiece {
    const id = this.nextId++;
    const prims = d.prims;
    const first = prims[0];
    const last = prims[prims.length - 1];
    const start = first.s0;
    const end = last.s0 + last.len;
    const samples = this.buildSamples(prims, start, end);

    const tubes: Prim[] = [];
    const rects: Rect[] = [];
    const walls: Wall[] = [];
    const stubs: StubData[] = [];
    const deadEnds: DeadEnd[] = [];
    let junction: JunctionData | null = null;

    // AABB of everything drivable
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    const grow = (x: number, z: number, r: number) => {
      minX = Math.min(minX, x - r);
      maxX = Math.max(maxX, x + r);
      minZ = Math.min(minZ, z - r);
      maxZ = Math.max(maxZ, z + r);
    };
    for (let i = 0; i < samples.count; i++) grow(samples.x[i], samples.z[i], 0);
    const routeBounds: Bounds = {
      x: (minX + maxX) / 2,
      z: (minZ + maxZ) / 2,
      r: Math.hypot(maxX - minX, maxZ - minZ) / 2 + 0.1,
    };
    minX -= HW;
    minZ -= HW;
    maxX += HW;
    maxZ += HW;

    if (d.junction) {
      const h = first.h0;
      const fx = Math.sin(h);
      const fz = Math.cos(h);
      const rx = -fz;
      const rz = fx;
      const cx = first.x0 + fx * HW;
      const cz = first.z0 + fz * HW;
      const corner = (a: number, b: number) => new THREE.Vector3(cx + fx * a + rx * b, 0, cz + fz * a + rz * b);
      const corners = [corner(-HW, -HW), corner(-HW, HW), corner(HW, HW), corner(HW, -HW)];
      const open: Record<JunctionSide, boolean> = {
        back: true,
        left: d.junction.exits.includes('left'),
        right: d.junction.exits.includes('right'),
        straight: d.junction.exits.includes('straight'),
      };
      rects.push(makeRect(cx, cz, h, HW, HW));
      const [bl, br, fr, fl] = corners;
      // Reflex corners between two attached roads.
      const cornerSides: Array<[JunctionSide, JunctionSide]> = [
        ['back', 'left'],
        ['back', 'right'],
        ['straight', 'right'],
        ['straight', 'left'],
      ];
      corners.forEach((c, i) => {
        const [a, b] = cornerSides[i];
        if (!open[a] || !open[b]) return;
        const dx = cx - c.x;
        const dz = cz - c.z;
        const l = Math.hypot(dx, dz);
        walls.push(pointWall(c.x, c.z, dx / l, dz / l));
      });
      if (!open.right) walls.push(segWall(br.x, br.z, fr.x, fr.z, -rx, -rz));
      if (!open.straight) walls.push(segWall(fr.x, fr.z, fl.x, fl.z, -fx, -fz));
      if (!open.left) walls.push(segWall(fl.x, fl.z, bl.x, bl.z, rx, rz));
      const info: JunctionInfo = {
        id,
        distance: start + first.len / 2,
        position: new THREE.Vector3(cx, 0, cz),
        turn: d.junction.turn,
        exits: [...d.junction.exits],
      };
      junction = { info, centre: info.position.clone(), heading: h, half: HW, corners, open };

      let stubIndex = 2;
      for (const side of d.junction.exits) {
        const L = d.junction.stubLengths[side];
        if (L === undefined) continue;
        const hs = h + SIDE_OFFSET[side];
        const sfx = Math.sin(hs);
        const sfz = Math.cos(hs);
        const srx = -sfz;
        const srz = sfx;
        const sx = cx + sfx * HW;
        const sz = cz + sfz * HW;
        const ex = sx + sfx * L;
        const ez = sz + sfz * L;
        rects.push(makeRect(sx + (sfx * L) / 2, sz + (sfz * L) / 2, hs, L / 2, HW));
        walls.push(segWall(sx - srx * HW, sz - srz * HW, ex - srx * HW, ez - srz * HW, srx, srz));
        walls.push(segWall(sx + srx * HW, sz + srz * HW, ex + srx * HW, ez + srz * HW, -srx, -srz));
        walls.push(segWall(ex - srx * HW, ez - srz * HW, ex + srx * HW, ez + srz * HW, -sfx, -sfz));
        const endPos = new THREE.Vector3(ex, 0, ez);
        stubs.push({
          id: id * 8 + stubIndex++,
          side,
          start: new THREE.Vector3(sx, 0, sz),
          end: endPos,
          heading: hs,
          length: L,
          halfWidth: HW,
        });
        deadEnds.push({ kind: 'stub', position: endPos.clone(), heading: hs, halfWidth: HW });
        grow(ex, ez, HW);
      }
    } else {
      for (const p of prims) {
        tubes.push(p);
        walls.push(primWall(p, HW), primWall(p, -HW));
      }
    }

    const startCap = this.capWall(first.x0, first.z0, first.h0, 1);
    const e = primEval(last, last.len, this.xzh);
    const endCap = this.capWall(e.x, e.z, e.h, -1);
    if (start === 0) {
      walls.push(startCap);
      deadEnds.push({
        kind: 'start',
        position: new THREE.Vector3(first.x0, 0, first.z0),
        heading: first.h0 + Math.PI,
        halfWidth: HW,
      });
    }

    const bounds: Bounds = {
      x: (minX + maxX) / 2,
      z: (minZ + maxZ) / 2,
      r: Math.hypot(maxX - minX, maxZ - minZ) / 2 + 0.1,
    };

    return {
      id,
      kind: d.kind,
      start,
      end,
      halfWidth: HW,
      prims,
      samples,
      junction,
      stubs,
      deadEnds,
      bounds,
      routeBounds,
      tubes,
      rects,
      walls,
      startCap,
      endCap,
    };
  }

  /** Wall across the road at (x, z); `inward` +1 = road lies ahead (forward), −1 = behind. */
  private capWall(x: number, z: number, h: number, inward: 1 | -1): Wall {
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const rx = -fz;
    const rz = fx;
    return segWall(x - rx * HW, z - rz * HW, x + rx * HW, z + rz * HW, fx * inward, fz * inward);
  }

  private buildSamples(prims: readonly Prim[], start: number, end: number): PieceSamples {
    const len = end - start;
    const n = Math.max(2, Math.ceil(len / SAMPLE_STEP));
    const count = n + 1;
    const distance = new Float64Array(count);
    const x = new Float64Array(count);
    const z = new Float64Array(count);
    const heading = new Float64Array(count);
    const curvature = new Float64Array(count);
    const e = this.xzh;
    let pi = 0;
    for (let i = 0; i < count; i++) {
      const d = i === n ? end : start + (len * i) / n;
      while (pi < prims.length - 1 && d > prims[pi].s0 + prims[pi].len) pi++;
      const p = prims[pi];
      primEval(p, clamp(d - p.s0, 0, p.len), e);
      distance[i] = d;
      x[i] = e.x;
      z[i] = e.z;
      heading[i] = e.h;
      curvature[i] = p.k;
    }
    return { count, distance, x, z, heading, curvature };
  }
}
