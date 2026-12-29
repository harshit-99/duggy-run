import * as THREE from 'three';
import type { Rng } from '../../core/rng';
import { GeoBuilder, type ColorLike } from './GeoBuilder';
import type { SignAtlas } from './textures';
import type { ThemeStyle } from './themes';

/**
 * The set of builders scenery is written into for one road piece:
 * `main` (lit, vertex coloured), `glow` (unlit: lit windows, bulbs, neon) and `sign`
 * (textured with the sign atlas). All share the same local frame.
 */
export class Kit {
  readonly main = new GeoBuilder();
  readonly glow = new GeoBuilder();
  readonly sign = new GeoBuilder(true);

  constructor(
    readonly atlas: SignAtlas,
    readonly style: ThemeStyle,
    readonly rng: Rng,
  ) {}

  frame(x: number, y: number, z: number, rotY: number): this {
    this.main.frame(x, y, z, rotY);
    this.glow.frame(x, y, z, rotY);
    this.sign.frame(x, y, z, rotY);
    return this;
  }

  private lastPick: unknown = null;

  /** Pick from `items`, avoiding an immediate repeat (e.g. two identical shop signs side by side). */
  pickFresh<T>(items: readonly T[]): T {
    let v = this.rng.pick(items);
    if (v === this.lastPick && items.length > 1) v = this.rng.pick(items);
    this.lastPick = v;
    return v;
  }

  /** Textured panel facing local −Z. */
  signPanel(cx: number, cy: number, cz: number, w: number, h: number, label: string, ry = 0): void {
    this.sign.panel(cx, cy, cz, w, h, 0xffffff, this.atlas.uv(label), ry);
  }

  /** Window that is dark by day and randomly lit at night. */
  window(cx: number, cy: number, cz: number, w: number, h: number, ry = 0): void {
    const s = this.style;
    if (s.litFraction > 0 && this.rng.chance(s.litFraction)) {
      this.glow.panel(cx, cy, cz, w, h, this.rng.pick(s.windowLit), undefined, ry);
    } else {
      this.main.panel(cx, cy, cz, w, h, s.windowDark, undefined, ry);
    }
  }

  pick<T>(items: readonly T[]): T {
    return this.rng.pick(items);
  }
}

/* ------------------------------------------------------------------ */
/* Instanced prototypes (built once, origin at ground centre, +Z = towards the road) */
/* ------------------------------------------------------------------ */

function flatGeo(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.computeVertexNormals();
  if (n !== g) g.dispose();
  return n;
}

const BLOB = flatGeo(new THREE.IcosahedronGeometry(1, 1));
const BLOB_LOW = flatGeo(new THREE.IcosahedronGeometry(1, 0));
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

function blob(b: GeoBuilder, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: ColorLike, low = false) {
  _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0.3 * x, 0.7 * z, 0)), _s.set(sx, sy, sz));
  b.geometry(low ? BLOB_LOW : BLOB, _m, color);
}

export function neemTreeGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.cylinder(0, 0, 0, 0.26, 0.17, 3.0, 6, 0x6b4a2f, false);
  b.beam(0, 2.4, 0, 0.9, 3.6, 0.3, 0.16, 0x6b4a2f);
  b.beam(0, 2.6, 0, -0.8, 3.7, -0.4, 0.14, 0x6b4a2f);
  blob(b, 0, 4.3, 0, 2.3, 1.7, 2.3, 0x4c9a3c);
  blob(b, 1.2, 3.8, 0.5, 1.5, 1.2, 1.5, 0x3f8a35);
  blob(b, -1.1, 3.9, -0.4, 1.6, 1.25, 1.6, 0x5aab45);
  blob(b, 0.2, 5.3, -0.3, 1.4, 1.0, 1.4, 0x66b84d);
  return b.build();
}

/** Columnar ashoka (Polyalthia) tree: slim trunk and a tall stack of drooping leaf clumps. */
export function ashokaTreeGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.cylinder(0, 0, 0, 0.15, 0.1, 2.2, 5, 0x5d4030, false);
  const layers: Array<[number, number, number]> = [
    [1.9, 1.05, 0.9],
    [3.0, 1.0, 0.9],
    [4.1, 0.9, 0.85],
    [5.1, 0.75, 0.8],
    [6.0, 0.55, 0.7],
    [6.75, 0.32, 0.5],
  ];
  layers.forEach(([y, r, h], i) => blob(b, 0, y, 0, r, h, r, i % 2 ? 0x3f8f3a : 0x4fa043, true));
  return b.build();
}

export function palmTreeGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  let px = 0;
  let py = 0;
  for (let i = 1; i <= 6; i++) {
    const y = i * 1.25;
    const x = 0.06 * i * i * 0.5;
    b.beam(px, py, 0, x, y, 0, 0.32 - i * 0.02, i % 2 ? 0x8a6a45 : 0x7a5c3a);
    px = x;
    py = y;
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const len = 3.2;
    const ex = px + Math.sin(a) * len;
    const ez = Math.cos(a) * len;
    b.beam(px, py, 0, (px + ex) / 2, py + 0.5, ez / 2, 0.12, 0x3f9a3a);
    b.beam((px + ex) / 2, py + 0.5, ez / 2, ex, py - 0.9, ez, 0.1, 0x4caf45);
    // leaf blade
    _m.compose(
      _v.set((px + ex) / 2, py + 0.2, ez / 2),
      _q.setFromEuler(_e.set(0, a, 0.0)),
      _s.set(0.9, 0.06, len * 0.55),
    );
    b.geometry(BLOB_LOW, _m, k % 2 ? 0x2f8a34 : 0x46a83e);
  }
  for (let k = 0; k < 3; k++) blob(b, px + Math.sin(k * 2.1) * 0.3, py - 0.35, Math.cos(k * 2.1) * 0.3, 0.2, 0.2, 0.2, 0x6b4a1f, true);
  return b.build();
}

export function bushGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  blob(b, 0, 0.55, 0, 1.2, 0.75, 1.2, 0x4f9a3f);
  blob(b, 0.6, 0.45, 0.3, 0.8, 0.55, 0.8, 0x5fae48);
  return b.build();
}

/** Lamp post; the arm reaches towards local +Z (over the road). */
export function lampPostGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.block(0, 0, 0, 0.35, 0.5, 0.35, 0x6b7280);
  b.cylinder(0, 0.5, 0, 0.1, 0.07, 6.6, 6, 0x7d8594, false);
  b.beam(0, 6.9, -0.05, 0, 7.05, 2.1, 0.09, 0x7d8594);
  b.box(0, 6.95, 2.25, 0.45, 0.2, 0.8, 0x4b5160);
  return b.build();
}

export function lampBulbGeometry(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.box(0, 6.82, 2.25, 0.34, 0.06, 0.62, 0xffffff);
  return b.build();
}

export function poolGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}

/* ------------------------------------------------------------------ */
/* Static props (written into a Kit at its current frame, facing −Z = road) */
/* ------------------------------------------------------------------ */

const SCOOTER_COLORS = [0xe63946, 0x1d7cf2, 0xffb703, 0x2a9d8f, 0xffffff, 0x8338ec, 0x06d6a0];

/** Static props below take WORLD (x, z) + yaw, set the kit frame, draw in local space and reset it. */
export function scooter(k: Kit, x: number, z: number, ry: number): void {
  k.frame(x, 0, z, ry);
  const b = k.main;
  const c = k.pick(SCOOTER_COLORS);
  b.box(0, 0.25, 0.62, 0.1, 0.46, 0.46, 0x1b1b1b);
  b.box(0, 0.25, -0.62, 0.1, 0.46, 0.46, 0x1b1b1b);
  b.box(0, 0.42, 0.05, 0.36, 0.1, 0.9, 0x333333);
  b.box(0, 0.75, 0.55, 0.38, 0.75, 0.16, c);
  b.box(0, 0.62, -0.38, 0.44, 0.42, 0.6, c);
  b.box(0, 0.88, -0.36, 0.34, 0.1, 0.62, 0x1b1b1b);
  b.box(0, 1.15, 0.6, 0.7, 0.06, 0.06, 0x2b2b2b);
  b.box(0, 1.08, 0.66, 0.2, 0.14, 0.08, 0xfff3b0);
  k.frame(0, 0, 0, 0);
}

export function bench(k: Kit, x: number, z: number, ry: number): void {
  k.frame(x, 0, z, ry);
  const b = k.main;
  const wood = 0x9c6b3c;
  b.box(0, 0.45, 0, 1.8, 0.07, 0.45, wood);
  for (const dx of [-0.75, 0.75]) b.block(dx, 0, 0, 0.08, 0.42, 0.4, 0x444444);
  b.box(0, 0.75, 0.22, 1.8, 0.35, 0.06, wood);
  k.frame(0, 0, 0, 0);
}

export function dustbin(k: Kit, x: number, z: number): void {
  k.frame(x, 0, z, 0);
  k.main.cylinder(0, 0, 0, 0.32, 0.36, 0.9, 7, k.pick([0x2a9d8f, 0x3a86ff, 0x6a994e]));
  k.frame(0, 0, 0, 0);
}

export function teaStall(k: Kit, x: number, z: number, ry: number): void {
  k.frame(x, 0, z, ry);
  const b = k.main;
  b.block(0, 0, 0.4, 2.4, 1.0, 1.2, 0x8d5a2b);
  b.box(0, 1.03, 0.2, 2.6, 0.06, 1.5, 0xd9c7a0);
  for (const dx of [-1.15, 1.15]) for (const dz of [-0.45, 1.0]) b.block(dx, 1.06, dz, 0.08, 1.4, 0.08, 0x5c4033);
  b.box(0, 2.55, 0.25, 2.9, 0.08, 2.0, 0x2b7bb9, -0.12);
  b.cylinder(-0.6, 1.06, 0.1, 0.16, 0.12, 0.3, 6, 0xc0c0c0);
  for (let i = 0; i < 5; i++) b.block(0.1 + i * 0.18, 1.06, -0.2, 0.08, 0.12, 0.08, 0xf5e6c8);
  k.signPanel(0, 2.15, -0.55, 1.6, 0.45, 'CHAI');
  k.frame(0, 0, 0, 0);
}

const FRUITS = [0xff7b00, 0xe63946, 0xffd60a, 0x70e000, 0x9d4edd];

export function fruitCart(k: Kit, x: number, z: number, ry: number): void {
  k.frame(x, 0, z, ry);
  const b = k.main;
  b.block(0, 0.55, 0, 2.0, 0.3, 1.1, 0x2d6a4f);
  for (const dx of [-0.6, 0.6]) b.box(dx, 0.33, 0, 0.5, 0.5, 1.2, 0x333333);
  for (let i = 0; i < 6; i++) b.block(-0.75 + i * 0.3, 0.85, -0.2 + (i % 2) * 0.35, 0.28, 0.18, 0.3, FRUITS[i % FRUITS.length]);
  b.block(0, 0.85, 0, 0.05, 1.4, 0.05, 0x555555);
  b.cylinder(0, 2.1, 0, 1.3, 0.05, 0.55, 8, k.pick([0xe63946, 0x1d7cf2, 0xffb703]));
  k.frame(0, 0, 0, 0);
}

/** Black roof-top water tank at LOCAL (x, y, z) of the builder's current frame. */
export function waterTank(b: GeoBuilder, x: number, y: number, z: number, r = 0.6): void {
  b.cylinder(x, y, z, r, r, r * 1.8, 8, 0x1c1c1c);
  b.cylinder(x, y + r * 1.8, z, r * 0.45, r * 0.4, 0.12, 6, 0x2a2a2a);
}

/** Concrete electric pole with a cross-arm along local X; wires attach at (±0.8 | 0, 8.55, 0). */
export function electricPole(k: Kit, x: number, z: number, ry: number): void {
  k.frame(x, 0, z, ry);
  const b = k.main;
  b.block(0, 0, 0, 0.24, 9, 0.24, 0x9a9a9a);
  b.box(0, 8.4, 0, 1.9, 0.12, 0.12, 0x6b6b6b);
  for (const o of [-0.8, 0, 0.8]) b.box(o, 8.55, 0, 0.08, 0.18, 0.08, 0xf1f1f1);
  k.frame(0, 0, 0, 0);
}

export function milestone(k: Kit, x: number, z: number, ry: number): void {
  k.frame(x, 0, z, ry);
  k.main.block(0, 0, 0, 0.55, 0.55, 0.22, 0xf5f5f5);
  k.main.block(0, 0.55, 0, 0.55, 0.28, 0.22, 0xffb703);
  k.signPanel(0, 0.42, -0.115, 0.5, 0.5, 'MILESTONE');
  k.frame(0, 0, 0, 0);
}

export function haystack(k: Kit, x: number, z: number, r: number): void {
  k.frame(x, 0, z, 0);
  k.main.cylinder(0, 0, 0, r, r * 0.95, r * 0.9, 8, 0xd8b45a, false);
  k.main.cylinder(0, r * 0.9, 0, r * 0.95, 0.05, r * 0.9, 8, 0xe2c26a, false);
  k.frame(0, 0, 0, 0);
}

export function billboard(k: Kit, label: string): void {
  const b = k.main;
  for (const dx of [-3, 3]) b.block(dx, 0, 0.2, 0.3, 4.2, 0.3, 0x5b6270);
  b.box(0, 5.6, 0.25, 9.6, 3.0, 0.3, 0x2d3142);
  k.signPanel(0, 5.6, 0.08, 9.2, 2.6, label);
  b.box(0, 7.2, 0.0, 9.6, 0.1, 0.5, 0x2d3142);
}

export function petrolPump(k: Kit): void {
  const b = k.main;
  b.block(0, -0.02, 5, 18, 0.07, 12, 0xbdbdbd);
  for (const dx of [-5, 5]) for (const dz of [2.5, 7.5]) b.block(dx, 0.05, dz, 0.45, 5.0, 0.45, 0xf1f1f1);
  b.box(0, 5.35, 5, 15, 0.7, 9, 0xffffff);
  b.box(0, 5.35, 0.48, 15.05, 0.3, 0.05, 0xd62828);
  b.box(0, 5.35, 9.52, 15.05, 0.3, 0.05, 0xd62828);
  for (const dx of [-3, 3]) {
    b.block(dx, 0.05, 5, 1.4, 0.2, 2.2, 0xdddddd);
    b.block(dx, 0.25, 5, 0.8, 1.7, 0.5, 0x0b6e4f);
    b.block(dx, 1.95, 5, 0.8, 0.25, 0.5, 0xffd60a);
  }
  b.block(0, 0.05, 11, 6, 3.2, 3, 0xfff1d6);
  b.block(0, 3.25, 11, 6.3, 0.2, 3.3, 0x0b6e4f);
  k.window(-1.5, 1.6, 9.48, 1.6, 1.2);
  k.window(1.5, 1.6, 9.48, 1.6, 1.2);
  b.block(-8, 0.05, -0.5, 0.25, 5.5, 0.25, 0x5b6270);
  b.box(-8, 6.0, -0.5, 3.8, 1.1, 0.2, 0x0b6e4f);
  k.signPanel(-8, 6.0, -0.62, 3.6, 0.95, 'PETROL');
}

export function barricade(k: Kit, halfWidth: number, roadClosed: boolean): void {
  const b = k.main;
  const span = halfWidth * 2;
  const n = 6;
  const seg = span / n;
  const stripes = k.atlas.uv('STRIPES');
  for (let i = 0; i <= n; i++) {
    const x = -halfWidth + i * seg;
    b.block(x, 0, 0, 0.12, 1.2, 0.12, 0xeeeeee);
    b.block(x, 0, 0, 0.5, 0.06, 0.5, 0x333333);
  }
  for (let i = 0; i < n; i++) {
    const x = -halfWidth + (i + 0.5) * seg;
    for (const y of [0.55, 1.0]) k.sign.box(x, y, 0, seg - 0.05, 0.32, 0.06, 0xffffff, 0, 0, 0, stripes);
  }
  for (const x of [-halfWidth - 1.2, halfWidth + 1.2]) {
    b.cylinder(x, 0, 0.3, 0.3, 0.3, 0.9, 8, 0xff6b1a);
    b.cylinder(x, 0.3, 0.3, 0.305, 0.305, 0.2, 8, 0xffffff, false);
  }
  if (roadClosed) {
    for (const x of [-1.7, 1.7]) b.block(x, 0, 0.1, 0.12, 2.9, 0.12, 0xcccccc);
    b.box(0, 2.45, 0.13, 4.1, 1.1, 0.08, 0xffffff);
    k.signPanel(0, 2.45, 0.08, 4.0, 1.0, 'ROAD CLOSED');
  }
}
