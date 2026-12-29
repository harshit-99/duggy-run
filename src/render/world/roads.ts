import * as THREE from 'three';
import { ROAD } from '../../core/sizes';
import type { DeadEnd, JunctionSide, TrackPiece } from '../../sim/track/Track';
import type { GeoBuilder } from './GeoBuilder';
import { barricade, type Kit } from './props';
import { PLAIN_TEX_SIZE, ROAD_TEX_LENGTH } from './textures';
import type { ThemeStyle } from './themes';

export const SIDEWALK = ROAD.sidewalkWidth;
export const CURB_TOP = ROAD.curbHeight;
export const SIDEWALK_TOP = CURB_TOP - 0.02;
const CURB_W = 0.3;
const MARK_Y = 0.03;
const GROUND_Y = -0.06;

export interface RoadGeometry {
  /** Marked asphalt (route ribbon + stubs), road texture. */
  road: GeoBuilder;
  /** Junction squares, plain asphalt texture. */
  plain: GeoBuilder;
}

/** Vertical quad between two XZ points, oriented to face (nx, nz). */
function vquad(b: GeoBuilder, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, nx: number, nz: number, color: number) {
  const cx = -(z1 - z0);
  const cz = x1 - x0;
  if (cx * nx + cz * nz >= 0) b.quadWorld(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0, color);
  else b.quadWorld(x1, y0, z1, x0, y0, z0, x0, y1, z0, x1, y1, z1, color);
}

interface EdgePoint {
  x: number;
  z: number;
  /** Outward unit normal (away from the road). */
  nx: number;
  nz: number;
  /** Distance along the edge (for colour parity). */
  d: number;
}

/** Curb (painted blocks) + sidewalk + outer face along one road edge. */
function sideWalk(b: GeoBuilder, pts: readonly EdgePoint[], s: ThemeStyle): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    const curb = Math.floor(p.d + 0.01) % 2 === 0 ? s.curbA : s.curbB;
    const tile = Math.floor(p.d / 2 + 0.01) % 2 === 0 ? s.sidewalk : s.sidewalkAlt;
    const at = (e: EdgePoint, o: number): [number, number] => [e.x + e.nx * o, e.z + e.nz * o];
    const [p0x, p0z] = at(p, 0);
    const [q0x, q0z] = at(q, 0);
    const [p1x, p1z] = at(p, CURB_W);
    const [q1x, q1z] = at(q, CURB_W);
    const [p2x, p2z] = at(p, SIDEWALK);
    const [q2x, q2z] = at(q, SIDEWALK);
    b.flat(p0x, p0z, q0x, q0z, q1x, q1z, p1x, p1z, CURB_TOP, curb);
    vquad(b, p0x, p0z, q0x, q0z, 0, CURB_TOP, -p.nx, -p.nz, curb);
    b.flat(p1x, p1z, q1x, q1z, q2x, q2z, p2x, p2z, SIDEWALK_TOP, tile);
    vquad(b, p2x, p2z, q2x, q2z, GROUND_Y, SIDEWALK_TOP, p.nx, p.nz, s.sidewalkAlt);
  }
}

/** Local frame helper: world = origin + a·fa + c·fc. */
class Frame2 {
  constructor(
    readonly ox: number,
    readonly oz: number,
    readonly ax: number,
    readonly az: number,
    readonly cx: number,
    readonly cz: number,
  ) {}
  static fromHeading(ox: number, oz: number, h: number): Frame2 {
    // a = forward, c = right
    return new Frame2(ox, oz, Math.sin(h), Math.cos(h), -Math.cos(h), Math.sin(h));
  }
  x(a: number, c: number): number {
    return this.ox + this.ax * a + this.cx * c;
  }
  z(a: number, c: number): number {
    return this.oz + this.az * a + this.cz * c;
  }
  rect(b: GeoBuilder, a0: number, a1: number, c0: number, c1: number, y: number, color: number): void {
    b.flat(this.x(a0, c0), this.z(a0, c0), this.x(a1, c0), this.z(a1, c0), this.x(a1, c1), this.z(a1, c1), this.x(a0, c1), this.z(a0, c1), y, color);
  }
  /** Vertical face along constant a (from c0 to c1) facing ±a. */
  faceA(b: GeoBuilder, a: number, c0: number, c1: number, y0: number, y1: number, sign: number, color: number): void {
    vquad(b, this.x(a, c0), this.z(a, c0), this.x(a, c1), this.z(a, c1), y0, y1, this.ax * sign, this.az * sign, color);
  }
  /** Vertical face along constant c (from a0 to a1) facing ±c. */
  faceC(b: GeoBuilder, c: number, a0: number, a1: number, y0: number, y1: number, sign: number, color: number): void {
    vquad(b, this.x(a0, c), this.z(a0, c), this.x(a1, c), this.z(a1, c), y0, y1, this.cx * sign, this.cz * sign, color);
  }
}

/** Curb running along constant c over [a0, a1], top on [c, c + w·side], road on the −side. */
function curbAlongA(b: GeoBuilder, f: Frame2, c: number, side: number, a0: number, a1: number, s: ThemeStyle, faceRoad = true) {
  const n = Math.max(1, Math.round(Math.abs(a1 - a0)));
  for (let i = 0; i < n; i++) {
    const s0 = a0 + ((a1 - a0) * i) / n;
    const s1 = a0 + ((a1 - a0) * (i + 1)) / n;
    const col = i % 2 === 0 ? s.curbA : s.curbB;
    f.rect(b, s0, s1, c, c + CURB_W * side, CURB_TOP, col);
    if (faceRoad) f.faceC(b, c, s0, s1, 0, CURB_TOP, -side, col);
  }
}

/** Curb running along constant a over [c0, c1], top on [a, a + w·side]. */
function curbAlongC(b: GeoBuilder, f: Frame2, a: number, side: number, c0: number, c1: number, s: ThemeStyle, faceRoad = true) {
  const n = Math.max(1, Math.round(Math.abs(c1 - c0)));
  for (let i = 0; i < n; i++) {
    const s0 = c0 + ((c1 - c0) * i) / n;
    const s1 = c0 + ((c1 - c0) * (i + 1)) / n;
    const col = i % 2 === 0 ? s.curbA : s.curbB;
    f.rect(b, a, a + CURB_W * side, s0, s1, CURB_TOP, col);
    if (faceRoad) f.faceA(b, a, s0, s1, 0, CURB_TOP, -side, col);
  }
}

/** Sidewalk block closing a dead end: beyond the end line, spanning the road + both sidewalks. */
function deadEndWalk(b: GeoBuilder, de: DeadEnd, s: ThemeStyle) {
  const f = Frame2.fromHeading(de.position.x, de.position.z, de.heading);
  const hw = de.halfWidth;
  f.rect(b, 0, SIDEWALK, -hw - SIDEWALK, hw + SIDEWALK, SIDEWALK_TOP, s.sidewalk);
  curbAlongC(b, f, 0, 1, -hw - CURB_W, hw + CURB_W, s);
  f.faceA(b, SIDEWALK, -hw - SIDEWALK, hw + SIDEWALK, GROUND_Y, SIDEWALK_TOP, 1, s.sidewalkAlt);
}

function dashes(b: GeoBuilder, f: Frame2, a0: number, a1: number, c0: number, c1: number, color: number) {
  f.rect(b, a0, a1, c0, c1, MARK_Y, color);
}

/** Road surfaces of a piece go to `geo`, curbs / sidewalks / markings / barricades to `kit`. */
export function buildRoad(piece: TrackPiece, prevIsJunction: boolean, geo: RoadGeometry, kit: Kit): void {
  const s = kit.style;
  const street = kit.main;
  const hw = piece.halfWidth;
  const smp = piece.samples;

  if (!piece.junction) {
    // Asphalt ribbon: straight prims need only their ends, curves every ~2 m.
    const curved = piece.prims.some((p) => !p.line);
    const stride = curved ? 2 : smp.count - 1;
    const idx: number[] = [];
    for (let i = 0; i < smp.count - 1; i += stride) idx.push(i);
    idx.push(smp.count - 1);
    for (let k = 0; k + 1 < idx.length; k++) {
      const i = idx[k];
      const j = idx[k + 1];
      const rxi = -Math.cos(smp.heading[i]);
      const rzi = Math.sin(smp.heading[i]);
      const rxj = -Math.cos(smp.heading[j]);
      const rzj = Math.sin(smp.heading[j]);
      const vi = smp.distance[i] / ROAD_TEX_LENGTH;
      const vj = smp.distance[j] / ROAD_TEX_LENGTH;
      geo.road.quadWorld(
        smp.x[i] - rxi * hw, 0, smp.z[i] - rzi * hw,
        smp.x[i] + rxi * hw, 0, smp.z[i] + rzi * hw,
        smp.x[j] + rxj * hw, 0, smp.z[j] + rzj * hw,
        smp.x[j] - rxj * hw, 0, smp.z[j] - rzj * hw,
        0xffffff,
        [0, vi, 1, vj],
      );
    }
    // Sidewalks (trimmed at the start after a junction: the junction draws the corners).
    const startD = piece.start + (prevIsJunction ? SIDEWALK : 0);
    for (const side of [1, -1]) {
      const pts: EdgePoint[] = [];
      for (let i = 0; i < smp.count; i++) {
        if (smp.distance[i] < startD - 1e-6) continue;
        const rx = -Math.cos(smp.heading[i]) * side;
        const rz = Math.sin(smp.heading[i]) * side;
        pts.push({ x: smp.x[i] + rx * hw, z: smp.z[i] + rz * hw, nx: rx, nz: rz, d: smp.distance[i] });
      }
      sideWalk(street, pts, s);
    }
  } else {
    buildJunction(piece, geo, kit);
  }

  for (const de of piece.deadEnds) {
    deadEndWalk(street, de, s);
    const fx = Math.sin(de.heading);
    const fz = Math.cos(de.heading);
    kit.frame(de.position.x + fx * 0.25, 0, de.position.z + fz * 0.25, de.heading);
    barricade(kit, de.halfWidth, true);
    kit.frame(0, 0, 0, 0);
  }
}

const SIDE_DIR: Record<JunctionSide, [number, number]> = {
  // [a, c] unit direction in the junction frame (a = entry forward, c = right)
  back: [-1, 0],
  straight: [1, 0],
  left: [0, -1],
  right: [0, 1],
};

function buildJunction(piece: TrackPiece, geo: RoadGeometry, kit: Kit): void {
  const j = piece.junction!;
  const s = kit.style;
  const street = kit.main;
  const hw = j.half;
  const W = SIDEWALK;
  const F = Frame2.fromHeading(j.centre.x, j.centre.z, j.heading);
  const open = j.open;

  junctionSquare(piece, geo.plain);

  // Stubs: marked asphalt along their axis + trimmed sidewalks.
  for (const st of piece.stubs) {
    const fx = Math.sin(st.heading);
    const fz = Math.cos(st.heading);
    const rx = -fz;
    const rz = fx;
    const L = st.length;
    const sx = st.start.x;
    const sz = st.start.z;
    const n = Math.max(1, Math.ceil(L / ROAD_TEX_LENGTH));
    for (let i = 0; i < n; i++) {
      const a0 = (L * i) / n;
      const a1 = (L * (i + 1)) / n;
      geo.road.quadWorld(
        sx + fx * a0 - rx * hw, 0, sz + fz * a0 - rz * hw,
        sx + fx * a0 + rx * hw, 0, sz + fz * a0 + rz * hw,
        sx + fx * a1 + rx * hw, 0, sz + fz * a1 + rz * hw,
        sx + fx * a1 - rx * hw, 0, sz + fz * a1 - rz * hw,
        0xffffff,
        [0, a0 / ROAD_TEX_LENGTH, 1, a1 / ROAD_TEX_LENGTH],
      );
    }
    for (const side of [1, -1]) {
      const pts: EdgePoint[] = [];
      for (let a = W; a <= L + 1e-6; a += 1) {
        pts.push({ x: sx + fx * a + rx * hw * side, z: sz + fz * a + rz * hw * side, nx: rx * side, nz: rz * side, d: a });
      }
      if (pts[pts.length - 1].d < L - 1e-6) {
        pts.push({ x: sx + fx * L + rx * hw * side, z: sz + fz * L + rz * hw * side, nx: rx * side, nz: rz * side, d: L });
      }
      sideWalk(street, pts, s);
    }
  }

  // Front corners (between the straight side and a side road).
  for (const [side, c] of [['left', -1], ['right', 1]] as const) {
    if (open.straight && open[side]) {
      F.rect(street, hw, hw + W, c * hw, c * (hw + W), SIDEWALK_TOP, s.sidewalk);
      curbAlongA(street, F, c * hw, c, hw, hw + W, s);
      curbAlongC(street, F, hw, 1, c * (hw + CURB_W), c * (hw + W), s);
    }
    // Back corners are covered by the entry road's sidewalk; add the side road's curb.
    if (open[side]) curbAlongC(street, F, -hw, -1, c * (hw + CURB_W), c * (hw + W), s);
  }

  // Closed sides of T junctions.
  if (!open.straight) {
    F.rect(street, hw, hw + W, -hw - W, hw + W, SIDEWALK_TOP, s.sidewalk);
    curbAlongC(street, F, hw, 1, -hw - W, hw + W, s);
    F.faceA(street, hw + W, -hw - W, hw + W, GROUND_Y, SIDEWALK_TOP, 1, s.sidewalkAlt);
  }
  for (const [side, c] of [['left', -1], ['right', 1]] as const) {
    if (open[side]) continue;
    F.rect(street, -hw, hw + W, c * hw, c * (hw + W), SIDEWALK_TOP, s.sidewalk);
    curbAlongA(street, F, c * hw, c, -hw, hw + W, s);
    F.faceC(street, c * (hw + W), -hw, hw + W, GROUND_Y, SIDEWALK_TOP, c, s.sidewalkAlt);
  }

  // Zebra crossings + stop lines on every attached road.
  for (const side of ['back', 'left', 'right', 'straight'] as const) {
    if (!open[side]) continue;
    const [da, dc] = SIDE_DIR[side];
    // Arm frame: a = outward along the arm, c = left of traffic coming into the junction.
    const ax = F.ax * da + F.cx * dc;
    const az = F.az * da + F.cz * dc;
    const arm = new Frame2(j.centre.x, j.centre.z, ax, az, -az, ax);
    for (let x = -hw + 0.8; x + 0.5 <= hw - 0.5; x += 1.0) dashes(street, arm, hw + 1, hw + 4, x, x + 0.5, 0xf4f4f4);
    dashes(street, arm, hw + 4.5, hw + 4.9, 0.2, hw - 0.6, 0xf4f4f4);
  }
}

/** Square asphalt with world-space UVs (plain texture). */
function junctionSquare(piece: TrackPiece, plain: GeoBuilder): void {
  const j = piece.junction;
  if (!j) return;
  const cs = j.corners;
  const t = PLAIN_TEX_SIZE;
  const c = new THREE.Color(0xffffff);
  const pts = [cs[0], cs[1], cs[2], cs[3]];
  // Ensure upward winding.
  const up = (pts[1].z - pts[0].z) * (pts[3].x - pts[0].x) - (pts[1].x - pts[0].x) * (pts[3].z - pts[0].z) > 0;
  if (!up) pts.reverse();
  const base = pts.map((p) => plain.vertex(p.x, 0, p.z, 0, 1, 0, c, p.x / t, p.z / t));
  plain.tri(base[0], base[1], base[2]);
  plain.tri(base[0], base[2], base[3]);
}
