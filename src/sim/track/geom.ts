import { clamp, wrapAngle } from '../../core/math';

/**
 * A centre-line primitive of the route: a straight line or a circular arc.
 * Heading convention: forward = (sin h, cos h), right = (-cos h, sin h) in (x, z).
 * Signed curvature k > 0 bends to the right (heading decreases with distance).
 */
export interface Prim {
  readonly line: boolean;
  /** Route distance at the start of the primitive. */
  readonly s0: number;
  readonly len: number;
  readonly x0: number;
  readonly z0: number;
  readonly h0: number;
  /** Signed curvature (0 for lines). */
  readonly k: number;
  /** Arc centre (arcs only). */
  readonly cx: number;
  readonly cz: number;
  /** Heading at the middle of the primitive. */
  readonly hMid: number;
}

export function makeLine(s0: number, x0: number, z0: number, h0: number, len: number): Prim {
  return { line: true, s0, len, x0, z0, h0, k: 0, cx: 0, cz: 0, hMid: h0 };
}

export function makeArc(s0: number, x0: number, z0: number, h0: number, len: number, k: number): Prim {
  return {
    line: false,
    s0,
    len,
    x0,
    z0,
    h0,
    k,
    cx: x0 - Math.cos(h0) / k,
    cz: z0 + Math.sin(h0) / k,
    hMid: h0 - (k * len) / 2,
  };
}

export interface XZH {
  x: number;
  z: number;
  h: number;
}

/** Position + heading at local distance `s` (0..len) along the primitive. */
export function primEval(p: Prim, s: number, out: XZH): XZH {
  if (p.line) {
    out.x = p.x0 + Math.sin(p.h0) * s;
    out.z = p.z0 + Math.cos(p.h0) * s;
    out.h = p.h0;
  } else {
    const h = p.h0 - p.k * s;
    out.x = p.cx + Math.cos(h) / p.k;
    out.z = p.cz - Math.sin(h) / p.k;
    out.h = h;
  }
  return out;
}

export interface PrimProjection {
  /** Clamped local distance of the closest point. */
  s: number;
  /** Unclamped local distance (outside [0, len] when beyond the ends). */
  sRaw: number;
  /** Signed lateral offset (+ = right of the travel direction). */
  lat: number;
  /** Squared distance to the closest point. */
  d2: number;
  px: number;
  pz: number;
}

export function projectPrim(p: Prim, x: number, z: number, r: PrimProjection): PrimProjection {
  if (p.line) {
    const fx = Math.sin(p.h0);
    const fz = Math.cos(p.h0);
    const dx = x - p.x0;
    const dz = z - p.z0;
    const t = dx * fx + dz * fz;
    const s = clamp(t, 0, p.len);
    r.sRaw = t;
    r.s = s;
    r.lat = -dx * fz + dz * fx;
    r.px = p.x0 + fx * s;
    r.pz = p.z0 + fz * s;
  } else {
    const vx = x - p.cx;
    const vz = z - p.cz;
    const sg = p.k > 0 ? 1 : -1;
    const h = Math.atan2(-sg * vz, sg * vx);
    const sRaw = p.len / 2 - wrapAngle(h - p.hMid) / p.k;
    const s = clamp(sRaw, 0, p.len);
    const hs = p.h0 - p.k * s;
    const c = Math.cos(hs);
    const sn = Math.sin(hs);
    r.sRaw = sRaw;
    r.s = s;
    r.px = p.cx + c / p.k;
    r.pz = p.cz - sn / p.k;
    r.lat = -(x - r.px) * c + (z - r.pz) * sn;
  }
  const ex = x - r.px;
  const ez = z - r.pz;
  r.d2 = ex * ex + ez * ez;
  return r;
}

export function newProjection(): PrimProjection {
  return { s: 0, sRaw: 0, lat: 0, d2: 0, px: 0, pz: 0 };
}

/* ------------------------------------------------------------------ */
/* Walls (boundary of the drivable area)                               */
/* ------------------------------------------------------------------ */

export const WallType = {
  Segment: 0,
  Arc: 1,
  /** Reflex corner of the drivable area (e.g. a junction corner between two roads). */
  Point: 2,
} as const;
export type WallType = (typeof WallType)[keyof typeof WallType];

/**
 * Boundary piece of the drivable area: a segment A→B, an arc around (cx, cz), or a corner
 * point at A. `nx/nz` = inward normal (segments) or fallback push direction (points).
 */
export interface Wall {
  readonly type: WallType;
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly nx: number;
  readonly nz: number;
  readonly cx: number;
  readonly cz: number;
  /** Signed radius factor: point(h) = c + q·(cos h, −sin h). */
  readonly q: number;
  readonly hMid: number;
  readonly halfSweep: number;
  /** +1 when the road is on the +right side of the wall, −1 otherwise. */
  readonly inSign: number;
}

const BASE_WALL = { ax: 0, az: 0, bx: 0, bz: 0, nx: 0, nz: 0, cx: 0, cz: 0, q: 0, hMid: 0, halfSweep: 0, inSign: 0 };

export function segWall(ax: number, az: number, bx: number, bz: number, nx: number, nz: number): Wall {
  return { ...BASE_WALL, type: WallType.Segment, ax, az, bx, bz, nx, nz };
}

export function pointWall(x: number, z: number, nx: number, nz: number): Wall {
  return { ...BASE_WALL, type: WallType.Point, ax: x, az: z, bx: x, bz: z, nx, nz };
}

/** Wall running parallel to a primitive at lateral offset `o` (+ = right edge). */
export function primWall(p: Prim, o: number): Wall {
  const inSign = o > 0 ? -1 : 1;
  if (p.line) {
    const rx = -Math.cos(p.h0);
    const rz = Math.sin(p.h0);
    const fx = Math.sin(p.h0);
    const fz = Math.cos(p.h0);
    const ax = p.x0 + rx * o;
    const az = p.z0 + rz * o;
    return segWall(ax, az, ax + fx * p.len, az + fz * p.len, rx * inSign, rz * inSign);
  }
  return {
    ...BASE_WALL,
    type: WallType.Arc,
    cx: p.cx,
    cz: p.cz,
    q: 1 / p.k - o,
    hMid: p.hMid,
    halfSweep: Math.abs(p.k * p.len) / 2,
    inSign,
  };
}

export interface WallHit {
  qx: number;
  qz: number;
  d2: number;
  /** Inward normal at the closest point. */
  nx: number;
  nz: number;
  /** False when the point projects beyond the ends of a segment / arc. */
  within: boolean;
}

export function newWallHit(): WallHit {
  return { qx: 0, qz: 0, d2: 0, nx: 0, nz: 0, within: true };
}

/** Closest point on the wall (clamped to its extent). */
export function closestOnWall(w: Wall, x: number, z: number, r: WallHit): WallHit {
  if (w.type === WallType.Segment) {
    const ex = w.bx - w.ax;
    const ez = w.bz - w.az;
    const l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((x - w.ax) * ex + (z - w.az) * ez) / l2 : 0;
    r.within = t >= 0 && t <= 1;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    r.qx = w.ax + ex * t;
    r.qz = w.az + ez * t;
    r.nx = w.nx;
    r.nz = w.nz;
  } else if (w.type === WallType.Arc) {
    const vx = x - w.cx;
    const vz = z - w.cz;
    const sg = w.q > 0 ? 1 : -1;
    const h = Math.atan2(-sg * vz, sg * vx);
    const raw = wrapAngle(h - w.hMid);
    r.within = Math.abs(raw) <= w.halfSweep;
    const hh = w.hMid + clamp(raw, -w.halfSweep, w.halfSweep);
    const c = Math.cos(hh);
    const s = Math.sin(hh);
    r.qx = w.cx + w.q * c;
    r.qz = w.cz - w.q * s;
    r.nx = -c * w.inSign;
    r.nz = s * w.inSign;
  } else {
    r.qx = w.ax;
    r.qz = w.az;
    r.nx = w.nx;
    r.nz = w.nz;
    r.within = true;
  }
  const dx = x - r.qx;
  const dz = z - r.qz;
  r.d2 = dx * dx + dz * dz;
  return r;
}

/* ------------------------------------------------------------------ */
/* Drivable shapes                                                     */
/* ------------------------------------------------------------------ */

/** Oriented rectangle: centre, forward heading, half extents along forward / right. */
export interface Rect {
  readonly cx: number;
  readonly cz: number;
  readonly fx: number;
  readonly fz: number;
  readonly halfLong: number;
  readonly halfSide: number;
}

export function makeRect(cx: number, cz: number, heading: number, halfLong: number, halfSide: number): Rect {
  return { cx, cz, fx: Math.sin(heading), fz: Math.cos(heading), halfLong, halfSide };
}

export function insideRect(r: Rect, x: number, z: number, margin: number): boolean {
  const dx = x - r.cx;
  const dz = z - r.cz;
  const along = dx * r.fx + dz * r.fz;
  const side = -dx * r.fz + dz * r.fx;
  return Math.abs(along) <= r.halfLong + margin && Math.abs(side) <= r.halfSide + margin;
}

const scratchProj = newProjection();

export function insideTube(p: Prim, halfWidth: number, x: number, z: number, margin: number): boolean {
  const r = projectPrim(p, x, z, scratchProj);
  return r.sRaw >= -margin && r.sRaw <= p.len + margin && Math.abs(r.lat) <= halfWidth + margin;
}
