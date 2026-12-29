import * as THREE from 'three';
import { NEON_SIGNS, SHOP_SIGNS } from './textures';
import { waterTank, type Kit } from './props';

/*
 * Building factories. They draw into the kit's CURRENT frame: origin at the middle of the
 * front facade on the ground, local −Z faces the road, the footprint spans
 * x ∈ [−w/2, w/2], z ∈ [0, d]. Anything at z < 0 (yard walls, awnings, goods) stays within
 * `frontSpace` metres of the facade.
 */

const _c = new THREE.Color();

function shade(hex: number, k: number): number {
  _c.setHex(hex);
  _c.r = Math.min(1, _c.r * k);
  _c.g = Math.min(1, _c.g * k);
  _c.b = Math.min(1, _c.b * k);
  return _c.getHex();
}

const AWNINGS: ReadonlyArray<readonly [number, number]> = [
  [0xe63946, 0xffffff],
  [0x2a9d8f, 0xffffff],
  [0x1d3557, 0xffd166],
  [0xf77f00, 0xffffff],
  [0x8338ec, 0xffc8dd],
  [0x06d6a0, 0xfff3b0],
];
const DOORS = [0x7a4b2a, 0x5c3d2e, 0x2f4858, 0x8c2f39];
const GATES = [0x2d6a4f, 0x7b2d26, 0x1d3557, 0x3d3d3d];

function roofTop(k: Kit, w: number, d: number, H: number, color: number, tank: boolean): void {
  const b = k.main;
  const ph = 0.7;
  b.block(0, H, 0.1, w, ph, 0.2, color);
  b.block(0, H, d - 0.1, w, ph, 0.2, color);
  b.block(-w / 2 + 0.1, H, d / 2, 0.2, ph, d - 0.4, color);
  b.block(w / 2 - 0.1, H, d / 2, 0.2, ph, d - 0.4, color);
  b.block(0, H, d / 2, w - 0.4, 0.04, d - 0.4, k.style.roof);
  if (tank) waterTank(b, k.rng.range(-w / 2 + 1.2, w / 2 - 1.2), H + 0.04, k.rng.range(d * 0.45, d - 1.2), k.rng.range(0.5, 0.75));
  if (k.rng.chance(0.35) && w > 7) b.block(w / 2 - 1.6, H, d - 1.6, 2.6, 2.6, 2.6, color);
}

/** Pastel colony house (2–4 storeys) with balconies, sunshades, roof tank and a boundary wall. */
export function colonyHouse(k: Kit, w: number, d: number, floors: number, yard: number): void {
  const b = k.main;
  const s = k.style;
  const color = k.pick(s.buildings);
  const trim = s.night ? shade(color, 1.25) : s.trim;
  const H = floors * 3 + 0.3;
  b.block(0, 0, d / 2, w + 0.12, 0.5, d + 0.12, shade(color, 0.75));
  b.block(0, 0, d / 2, w, H, d, color);
  roofTop(k, w, d, H, color, true);
  const n = Math.max(1, Math.floor((w - 0.8) / 2.8));
  const doorAt = k.rng.int(0, n - 1);
  for (let f = 0; f < floors; f++) {
    const y = f * 3;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (w / n) * (i + 0.5);
      if (f === 0 && i === doorAt) {
        b.panel(x, 1.1, -0.03, 1.1, 2.2, k.pick(DOORS));
        continue;
      }
      k.window(x, y + 1.6, -0.03, 1.2, 1.3);
      b.box(x, y + 2.45, -0.22, 1.6, 0.08, 0.45, trim);
    }
    if (f > 0 && k.rng.chance(0.55)) {
      const bw = Math.min(w - 1, k.rng.range(2.6, 4.5));
      const bx = k.rng.range(-w / 2 + bw / 2 + 0.3, w / 2 - bw / 2 - 0.3);
      b.box(bx, y + 0.05, -0.55, bw, 0.16, 1.1, trim);
      b.box(bx, y + 0.6, -1.08, bw, 0.9, 0.06, shade(trim, 0.85));
    }
  }
  // Side windows for corner views.
  for (let f = 0; f < floors; f++) {
    for (const sx of [-1, 1]) {
      if (k.rng.chance(0.6)) k.window(sx * (w / 2 + 0.03), f * 3 + 1.6, d * 0.4, 1.1, 1.2, (-sx * Math.PI) / 2);
    }
  }
  if (yard > 0.8) {
    const wallZ = -yard + 0.12;
    const wallCol = shade(color, 0.9);
    const gateW = 2.6;
    const gateX = k.rng.range(-w / 2 + gateW / 2 + 0.6, w / 2 - gateW / 2 - 0.6);
    const l0 = -w / 2;
    const l1 = gateX - gateW / 2;
    const r0 = gateX + gateW / 2;
    const r1 = w / 2;
    if (l1 - l0 > 0.1) b.block((l0 + l1) / 2, 0, wallZ, l1 - l0, 1.2, 0.22, wallCol);
    if (r1 - r0 > 0.1) b.block((r0 + r1) / 2, 0, wallZ, r1 - r0, 1.2, 0.22, wallCol);
    for (const px of [l1, r0]) b.block(px, 0, wallZ, 0.4, 1.6, 0.4, shade(color, 0.8));
    b.box(gateX, 0.7, wallZ, gateW - 0.2, 1.2, 0.06, k.pick(GATES));
    for (const sx of [-1, 1]) b.block(sx * (w / 2 - 0.11), 0, wallZ / 2, 0.22, 1.2, -wallZ, wallCol);
  }
}

/** Market shop-house: open shop front, striped awning, painted signboard, flats above. */
export function shopHouse(k: Kit, w: number, d: number, floors: number, neon: boolean): void {
  const b = k.main;
  const s = k.style;
  const color = k.pick(s.buildings);
  const H = 3.6 + (floors - 1) * 3 + 0.3;
  b.block(0, 0, d / 2, w, H, d, color);
  roofTop(k, w, d, H, color, k.rng.chance(0.7));
  // Shop opening: dark interior (warmly lit at night) with shelves of goods.
  const ow = w - 0.7;
  if (s.night) k.glow.panel(0, 1.4, -0.02, ow, 2.8, 0xb8743a);
  else b.panel(0, 1.4, -0.02, ow, 2.8, 0x3a2b22);
  const shelf = [0xff7b00, 0xe63946, 0xffd60a, 0x70e000, 0x3a86ff, 0xf1faee, 0xff70a6];
  for (const y of [0.9, 1.6, 2.2]) {
    for (let x = -ow / 2 + 0.3; x < ow / 2 - 0.3; x += 0.55) {
      const tgt = s.night ? k.glow : b;
      tgt.panel(x + 0.25, y, -0.04, 0.45, 0.32, k.pick(shelf));
    }
  }
  b.box(0, 2.6, -0.06, ow, 0.55, 0.1, 0xb8bec6);
  // Goods on the pavement.
  const goods = [0xff7b00, 0xe63946, 0xffd60a, 0x70e000, 0x3a86ff, 0xffffff];
  for (let i = 0; i < Math.floor(ow / 0.9); i++) {
    if (k.rng.chance(0.45)) b.block(-ow / 2 + 0.45 + i * 0.9, 0, -0.45, 0.7, k.rng.range(0.4, 0.9), 0.6, k.pick(goods));
  }
  // Awning.
  const [a, a2] = k.pick(AWNINGS);
  const strips = Math.max(3, Math.round(w / 0.8));
  const sw = (w - 0.2) / strips;
  for (let i = 0; i < strips; i++) {
    b.box(-w / 2 + 0.1 + sw * (i + 0.5), 3.05, -0.8, sw, 0.06, 1.7, i % 2 ? a : a2, -0.28);
  }
  // Signboard.
  const label = neon && s.night ? k.pickFresh(NEON_SIGNS) : k.pickFresh(SHOP_SIGNS);
  b.box(0, 3.95, -0.03, w - 0.3, 1.15, 0.06, 0x222222);
  k.signPanel(0, 3.95, -0.07, w - 0.5, 0.95, label);
  if (s.night && neon) {
    const nc = k.pick([0xff4fd8, 0x3df2ff, 0xffe066, 0x7bff6b]);
    k.glow.box(0, 4.48, -0.1, w - 0.3, 0.06, 0.06, nc);
    k.glow.box(0, 3.42, -0.1, w - 0.3, 0.06, 0.06, nc);
  }
  // Upper floors.
  for (let f = 1; f < floors; f++) {
    const y = 3.6 + (f - 1) * 3;
    const n = Math.max(1, Math.floor((w - 0.6) / 2.4));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (w / n) * (i + 0.5);
      k.window(x, y + 1.5, -0.03, 1.1, 1.3);
      if (k.rng.chance(0.25)) b.box(x + 0.9, y + 0.9, -0.25, 0.7, 0.45, 0.45, 0xf1f1f1);
    }
  }
}

/** Simple tall block for the second row / backdrop (window bands, roof tank). */
export function block(k: Kit, w: number, d: number, floors: number): void {
  const b = k.main;
  const s = k.style;
  const color = shade(k.pick(s.buildings), s.night ? 1 : 0.92);
  const H = floors * 3 + 0.3;
  b.block(0, 0, d / 2, w, H, d, color);
  roofTop(k, w, d, H, color, k.rng.chance(0.6));
  for (let f = 0; f < floors; f++) {
    const y = f * 3 + 1.6;
    if (s.night) {
      const n = Math.max(1, Math.floor(w / 2.6));
      for (let i = 0; i < n; i++) k.window(-w / 2 + (w / n) * (i + 0.5), y, -0.03, 1.2, 1.2);
    } else {
      b.panel(0, y, -0.03, w - 1.2, 1.2, s.windowDark);
    }
  }
}

/** Highway dhaba: low building, tin roof, big sign, charpais outside. */
export function dhaba(k: Kit, w: number, d: number): void {
  const b = k.main;
  const s = k.style;
  const color = k.pick(s.buildings);
  b.block(0, 0, d / 2, w, 3.2, d, color);
  b.box(0, 3.45, d / 2 - 0.8, w + 0.6, 0.12, d + 2.2, 0x9aa5b1, 0.06);
  b.panel(0, 1.3, -0.02, w * 0.5, 2.4, 0x3a2e28);
  for (const x of [-w * 0.38, w * 0.38]) k.window(x, 1.7, -0.03, 1.4, 1.1);
  b.box(0, 4.5, 0.2, Math.min(w, 8.4), 1.4, 0.12, 0x222222);
  k.signPanel(0, 4.5, 0.13, Math.min(w, 8.4) - 0.2, 1.2, 'DUGGY DHABA');
  for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) b.block(x, 3.2, 0.2, 0.12, 2.0, 0.12, 0x444444);
  // Charpais (rope cots).
  for (let i = 0; i < 3; i++) {
    const x = -w / 2 + 1.6 + i * 2.6;
    b.block(x, 0.38, -2.4, 1.0, 0.08, 1.9, 0xd9c19a);
    for (const dx of [-0.42, 0.42]) for (const dz of [-0.85, 0.85]) b.block(x + dx, 0, -2.4 + dz, 0.08, 0.4, 0.08, 0x6b4a2f);
  }
}
