import * as THREE from 'three';
import type { BikeModelId } from '../../core/contracts';
import { GeoBuilder, markShared, type V3 } from './builder';

/** Rig data of a bike model (bike space: +Z forward, +X = rider's left, origin on the ground between the wheels). */
export interface BikeRig {
  rR: number;
  rF: number;
  wb: number;
  headY: number;
  headZ: number;
  /** Centre between the rider's hip joints. */
  hip: V3;
  /** Forward lean of the rider's torso (rad). */
  torsoLean: number;
  /** Left grip (x > 0); mirrored for the right hand. */
  grip: V3;
  /** Left foot peg / floorboard spot. */
  foot: V3;
  /** Nitro flame origin (exhaust tip), flame points -Z. */
  exhaust: V3;
  tail: V3;
  tailSize: readonly [number, number];
}

export const BIKE_RIGS: Record<BikeModelId, BikeRig> = {
  scooter: {
    rR: 0.26, rF: 0.26, wb: 1.26, headY: 0.98, headZ: 0.36,
    hip: [0, 0.9, -0.26], torsoLean: 0.08, grip: [0.33, 1.06, 0.28], foot: [0.13, 0.37, 0.14],
    exhaust: [-0.17, 0.3, -0.85], tail: [0, 0.72, -0.95], tailSize: [0.2, 0.06],
  },
  street: {
    rR: 0.31, rF: 0.31, wb: 1.32, headY: 1.0, headZ: 0.36,
    hip: [0, 0.95, -0.22], torsoLean: 0.25, grip: [0.36, 1.1, 0.24], foot: [0.19, 0.36, -0.02],
    exhaust: [-0.2, 0.42, -0.81], tail: [0, 0.83, -0.88], tailSize: [0.14, 0.07],
  },
  dirt: {
    rR: 0.34, rF: 0.36, wb: 1.46, headY: 1.1, headZ: 0.4,
    hip: [0, 1.07, -0.14], torsoLean: 0.32, grip: [0.42, 1.22, 0.3], foot: [0.2, 0.44, -0.05],
    exhaust: [-0.17, 0.8, -0.75], tail: [0, 0.99, -1.11], tailSize: [0.08, 0.035],
  },
  sport: {
    rR: 0.31, rF: 0.31, wb: 1.42, headY: 0.98, headZ: 0.44,
    hip: [0, 0.95, -0.3], torsoLean: 0.7, grip: [0.3, 0.95, 0.36], foot: [0.2, 0.5, -0.24],
    exhaust: [-0.19, 0.5, -0.61], tail: [0, 1.0, -1.03], tailSize: [0.16, 0.05],
  },
};

export interface BikeTemplate {
  rig: BikeRig;
  rake: number;
  forkLen: number;
  /** Bike space, gloss material. */
  frame: THREE.BufferGeometry;
  /** Bike space, glow material (may be empty). */
  frameGlow: THREE.BufferGeometry;
  /** Steering-frame local (origin at the steering head, local -Y along the fork). */
  steer: THREE.BufferGeometry;
  steerGlow: THREE.BufferGeometry;
  /** Wheels centred on their axle, axle along X. */
  wheelF: THREE.BufferGeometry;
  wheelR: THREE.BufferGeometry;
  /** Brake light (white vertex colours, tinted by a per-view material). */
  brake: THREE.BufferGeometry;
  /** Left grip in steering-yaw local space. */
  gripLocal: THREE.Vector3;
}

const C = {
  black: 0x1b1c20,
  dark: 0x34373d,
  grey: 0x7d838c,
  chrome: 0xd5dae0,
  seat: 0x232326,
  tyre: 0x1d1d20,
  white: 0xf4f4f4,
  gold: 0xe0a31a,
  lens: 0xfff1c9,
  amber: 0xffa21a,
  spring: 0xffb300,
  red: 0xd62828,
};

interface Palette {
  paint: number;
  dark: number;
}

type B = GeoBuilder;

/** Points of a curved band (for fenders) in the (z, y) plane, angle measured from +Z towards +Y. */
function arcBand(cz: number, cy: number, rIn: number, rOut: number, a0: number, a1: number, n: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cz + Math.cos(a) * rOut, cy + Math.sin(a) * rOut]);
  }
  for (let i = n; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cz + Math.cos(a) * rIn, cy + Math.sin(a) * rIn]);
  }
  return pts;
}

function buildWheel(
  r: number,
  width: number,
  opts: { rim: number; spokes: number; spokeCol: number; knobby?: boolean; disc?: boolean; solidSpokes?: boolean },
): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const tube = Math.min(0.07, r * 0.22);
  b.torus(r - tube, tube, 6, 20, C.tyre, [0, 0, 0], [0, Math.PI / 2, 0], [1, 1, width / 2 / tube]);
  const rimR = r - tube * 1.85;
  b.torus(rimR, 0.018, 4, 20, opts.rim, [0, 0, 0], [0, Math.PI / 2, 0]);
  b.cyl(0.05, 0.05, width * 0.95, 10, C.dark, [0, 0, 0], [0, 0, Math.PI / 2]);
  const len = rimR - 0.04;
  const sw = opts.solidSpokes ? 0.045 : 0.014;
  for (let i = 0; i < opts.spokes; i++) {
    const a = (i / opts.spokes) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const d = 0.04 + len / 2;
    b.box(opts.solidSpokes ? 0.03 : 0.012, len, sw, opts.spokeCol, [0, c * d, s * d], [a, 0, 0]);
  }
  if (opts.disc !== false) b.cyl(r * 0.42, r * 0.42, 0.012, 14, C.chrome, [width * 0.36, 0, 0], [0, 0, Math.PI / 2]);
  if (opts.knobby) {
    const n = 22;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const off = i % 2 === 0 ? width * 0.22 : -width * 0.22;
      b.box(width * 0.42, 0.04, 0.05, C.tyre, [off, Math.cos(a) * (r - 0.005), Math.sin(a) * (r - 0.005)], [a, 0, 0]);
    }
  }
  return b.build();
}

function mirrorPair(s: B, x: number, y: number, z: number): void {
  for (const side of [-1, 1]) {
    s.tube([side * x, y, z], [side * (x + 0.05), y + 0.2, z - 0.02], 0.008, 4, C.dark);
    s.sphere(0.05, 6, 4, C.black, [side * (x + 0.06), y + 0.23, z - 0.02], [1, 0.65, 0.3]);
  }
}

function grips(s: B, x: number, y: number, z: number, col = C.black): void {
  for (const side of [-1, 1]) s.cyl(0.026, 0.026, 0.11, 8, col, [side * x, y, z], [0, 0, Math.PI / 2]);
}

type ModelFn = (f: B, fg: B, s: B, sg: B, rig: BikeRig, P: Palette, axisZ: (y: number) => number, rake: number) => void;

const scooter: ModelFn = (f, fg, s, sg, rig, P, axisZ) => {
  const zF = rig.wb / 2;
  const zR = -rig.wb / 2;
  const r = rig.rR;
  // rear body + seat
  f.profileX([[-0.98, 0.6], [-0.92, 0.74], [-0.6, 0.8], [-0.12, 0.78], [0.0, 0.62], [-0.04, 0.34], [-0.5, 0.34], [-0.84, 0.42]], 0.42, P.paint, 0, 0.04);
  f.profileX([[-0.82, 0.78], [-0.78, 0.86], [-0.45, 0.88], [-0.1, 0.87], [-0.03, 0.8], [-0.1, 0.77]], 0.34, C.seat, 0, 0.02);
  f.box(0.46, 0.035, 0.62, P.dark, [0, 0.55, -0.5]);
  f.box(0.24, 0.03, 0.12, C.chrome, [0, 0.83, -0.86]);
  // floorboard
  f.box(0.38, 0.1, 0.56, P.paint, [0, 0.3, 0.1]);
  f.box(0.34, 0.02, 0.5, C.black, [0, 0.36, 0.1]);
  // leg shield
  f.profileX([[0.3, 0.32], [0.42, 0.34], [0.5, 0.55], [0.52, 0.85], [0.46, 1.0], [0.38, 1.0], [0.38, 0.8], [0.34, 0.5]], 0.46, P.paint, 0, 0.03);
  f.box(0.36, 0.46, 0.02, C.dark, [0, 0.66, 0.36], [0.08, 0, 0]);
  // engine / swingarm (left) and muffler (right)
  f.box(0.1, 0.14, 0.5, C.dark, [0.14, 0.26, -0.5]);
  f.cyl(0.06, 0.07, 0.42, 10, C.dark, [-0.17, 0.3, -0.62], [Math.PI / 2, 0, 0]);
  f.cyl(0.045, 0.045, 0.05, 10, C.chrome, [-0.17, 0.3, -0.84], [Math.PI / 2, 0, 0]);
  f.profileX(arcBand(zR, r, r + 0.02, r + 0.06, 0.6, 2.3, 6), 0.12, C.black);
  f.box(0.2, 0.11, 0.015, C.white, [0, 0.5, -0.96]);
  fg.box(0.06, 0.04, 0.02, C.amber, [0.2, 0.93, 0.51]);
  fg.box(0.06, 0.04, 0.02, C.amber, [-0.2, 0.93, 0.51]);
  // steering
  const yTop = 0.8;
  for (const side of [-1, 1]) s.tube([side * 0.07, yTop, axisZ(yTop)], [side * 0.07, r, zF], 0.025, 6, C.chrome);
  s.profileX(arcBand(zF, r, r + 0.03, r + 0.07, 0.35, 2.3, 7), 0.14, P.paint);
  s.tube([0, yTop, axisZ(yTop)], [0, 1.0, axisZ(1.0)], 0.03, 6, C.dark);
  s.profileX([[0.18, 0.98], [0.2, 1.1], [0.42, 1.12], [0.49, 1.02], [0.4, 0.96]], 0.46, P.paint, 0, 0.03);
  s.tube([-0.38, 1.06, 0.28], [0.38, 1.06, 0.28], 0.016, 6, C.dark);
  grips(s, 0.34, 1.06, 0.28);
  mirrorPair(s, 0.22, 1.1, 0.3);
  sg.box(0.18, 0.06, 0.02, C.lens, [0, 1.06, 0.495]);
};

const street: ModelFn = (f, fg, s, sg, rig, P, axisZ, rake) => {
  const zF = rig.wb / 2;
  const zR = -rig.wb / 2;
  const r = rig.rR;
  f.tube([0, rig.headY - 0.05, axisZ(rig.headY - 0.05)], [0, 0.42, 0.28], 0.035, 6, C.black);
  f.tube([0, rig.headY - 0.05, axisZ(rig.headY - 0.05)], [0, 0.8, -0.3], 0.03, 6, C.black);
  // engine
  f.box(0.26, 0.26, 0.4, C.dark, [0, 0.48, 0.06]);
  for (let i = 0; i < 4; i++) f.box(0.3, 0.022, 0.16, C.grey, [0, 0.62 + i * 0.04, 0.2], [-0.4, 0, 0]);
  f.cyl(0.11, 0.11, 0.04, 14, C.chrome, [0.15, 0.46, 0.02], [0, 0, Math.PI / 2]);
  // tank, seat, panels, tail
  f.profileX([[-0.08, 0.8], [-0.04, 0.92], [0.12, 1.0], [0.32, 0.98], [0.4, 0.88], [0.32, 0.76], [0.02, 0.74]], 0.36, P.paint, 0, 0.04);
  f.profileX([[0.0, 0.86], [0.3, 0.95], [0.34, 0.9], [0.04, 0.82]], 0.37, C.white);
  f.profileX([[-0.8, 0.82], [-0.76, 0.89], [-0.4, 0.91], [-0.06, 0.9], [-0.02, 0.84], [-0.1, 0.8]], 0.3, C.seat, 0, 0.02);
  f.profileX([[-0.46, 0.6], [-0.44, 0.82], [-0.06, 0.82], [-0.12, 0.6]], 0.3, P.paint, 0, 0.02);
  f.profileX([[-0.92, 0.8], [-0.84, 0.87], [-0.6, 0.85], [-0.5, 0.76], [-0.88, 0.74]], 0.24, P.paint, 0, 0.02);
  // swingarm, shocks
  for (const side of [-1, 1]) {
    f.tube([side * 0.12, 0.42, -0.05], [side * 0.1, r, zR], 0.025, 6, C.black);
    f.tube([side * 0.13, 0.36, -0.58], [side * 0.13, 0.8, -0.44], 0.02, 6, C.chrome);
    f.tube([side * 0.13, 0.45, -0.55], [side * 0.13, 0.7, -0.47], 0.035, 6, C.red);
  }
  // exhaust (right side = -X)
  f.tube([-0.1, 0.55, 0.28], [-0.14, 0.3, 0.18], 0.028, 6, C.chrome);
  f.tube([-0.14, 0.3, 0.18], [-0.19, 0.34, -0.38], 0.028, 6, C.chrome);
  f.tube([-0.2, 0.36, -0.36], [-0.2, 0.42, -0.8], 0.055, 10, C.chrome, 0.045);
  f.box(0.03, 0.08, 0.6, C.black, [0.13, 0.36, -0.35], [-0.08, 0, 0]);
  f.profileX(arcBand(zR, r, r + 0.03, r + 0.06, 0.9, 2.1, 6), 0.14, C.black);
  f.box(0.2, 0.12, 0.015, C.white, [0, 0.7, -0.93]);
  // steering
  const yTop = rig.headY + 0.02;
  for (const side of [-1, 1]) {
    s.tube([side * 0.09, yTop, axisZ(yTop)], [side * 0.09, 0.62, axisZ(0.62)], 0.022, 6, C.chrome);
    s.tube([side * 0.09, 0.64, axisZ(0.64)], [side * 0.09, r, zF], 0.03, 6, C.dark);
    s.tube([side * 0.08, yTop, axisZ(yTop)], [side * 0.1, 1.1, 0.24], 0.016, 6, C.chrome);
  }
  s.box(0.26, 0.04, 0.08, C.dark, [0, yTop, axisZ(yTop)], [-rake, 0, 0]);
  s.cyl(0.1, 0.08, 0.12, 12, C.black, [0, 0.94, axisZ(0.94) + 0.12], [Math.PI / 2, 0, 0]);
  s.box(0.2, 0.1, 0.02, P.paint, [0, 1.06, axisZ(1.06) + 0.12], [-0.4, 0, 0]);
  s.profileX(arcBand(zF, r, r + 0.02, r + 0.05, 0.4, 1.9, 6), 0.12, P.paint);
  s.tube([-0.38, 1.1, 0.24], [0.38, 1.1, 0.24], 0.016, 6, C.chrome);
  grips(s, 0.34, 1.1, 0.24);
  s.cyl(0.05, 0.05, 0.04, 10, C.dark, [0, 1.12, axisZ(1.12) + 0.02], [Math.PI / 2 - 0.5, 0, 0]);
  mirrorPair(s, 0.24, 1.12, 0.26);
  sg.cyl(0.08, 0.08, 0.01, 12, C.lens, [0, 0.94, axisZ(0.94) + 0.185], [Math.PI / 2, 0, 0]);
  fg.box(0.05, 0.035, 0.02, C.amber, [0.1, 0.82, -0.86]);
  fg.box(0.05, 0.035, 0.02, C.amber, [-0.1, 0.82, -0.86]);
};

const dirt: ModelFn = (f, fg, s, sg, rig, P, axisZ, rake) => {
  const zF = rig.wb / 2;
  const zR = -rig.wb / 2;
  f.tube([0, 1.04, axisZ(1.04)], [0, 0.4, 0.25], 0.03, 6, C.grey);
  f.tube([0, 1.04, axisZ(1.04)], [0, 0.85, -0.25], 0.03, 6, C.grey);
  f.box(0.24, 0.3, 0.34, C.dark, [0, 0.52, 0.1]);
  f.box(0.2, 0.16, 0.18, C.grey, [0, 0.72, 0.16], [-0.3, 0, 0]);
  f.profileX([[-0.12, 0.92], [0.02, 1.05], [0.36, 1.06], [0.44, 0.86], [0.2, 0.7], [-0.04, 0.78]], 0.4, P.paint, 0, 0.03);
  f.profileX([[0.1, 0.8], [0.36, 0.98], [0.4, 0.9], [0.2, 0.74]], 0.41, C.white);
  f.profileX([[-0.88, 0.98], [-0.84, 1.04], [0.02, 1.08], [0.14, 1.02], [-0.8, 0.96]], 0.22, C.seat, 0, 0.02);
  f.profileX([[-0.62, 0.76], [-0.52, 0.98], [-0.12, 0.98], [-0.18, 0.72]], 0.3, C.white, 0, 0.02);
  f.profileX([[-1.14, 1.02], [-1.12, 1.06], [-0.6, 1.03], [-0.6, 0.96], [-1.0, 0.98]], 0.2, P.paint);
  for (const side of [-1, 1]) f.tube([side * 0.1, 0.45, -0.02], [side * 0.09, rig.rR, zR], 0.028, 6, C.grey);
  f.tube([0, 0.5, -0.16], [0, 0.92, -0.32], 0.05, 8, C.spring);
  f.tube([-0.08, 0.66, 0.3], [-0.14, 0.48, 0.24], 0.03, 6, C.grey);
  f.tube([-0.14, 0.48, 0.24], [-0.17, 0.66, -0.2], 0.03, 6, C.grey);
  f.tube([-0.17, 0.66, -0.2], [-0.17, 0.8, -0.74], 0.055, 10, C.chrome, 0.05);
  // steering
  const yTop = 1.12;
  for (const side of [-1, 1]) {
    s.tube([side * 0.1, yTop, axisZ(yTop)], [side * 0.1, 0.75, axisZ(0.75)], 0.036, 6, C.gold);
    s.tube([side * 0.1, 0.77, axisZ(0.77)], [side * 0.1, rig.rF, zF], 0.027, 6, C.black);
    s.tube([side * 0.07, yTop, axisZ(yTop)], [side * 0.1, 1.22, 0.3], 0.018, 6, C.dark);
  }
  s.box(0.28, 0.04, 0.09, C.dark, [0, yTop, axisZ(yTop)], [-rake, 0, 0]);
  s.box(0.28, 0.04, 0.09, C.dark, [0, 0.97, axisZ(0.97)], [-rake, 0, 0]);
  s.profileX([[0.36, 0.92], [0.7, 0.9], [1.08, 0.82], [1.06, 0.78], [0.7, 0.84], [0.38, 0.86]], 0.16, P.paint);
  s.box(0.24, 0.22, 0.02, C.white, [0, 1.02, axisZ(1.02) + 0.1], [-0.35, 0, 0]);
  s.tube([-0.44, 1.22, 0.3], [0.44, 1.22, 0.3], 0.016, 6, C.dark);
  s.box(0.16, 0.045, 0.045, P.paint, [0, 1.245, 0.31]);
  grips(s, 0.4, 1.22, 0.3);
  sg.box(0.09, 0.04, 0.01, C.lens, [0, 0.96, axisZ(0.96) + 0.13], [-0.35, 0, 0]);
};

const sport: ModelFn = (f, fg, s, sg, rig, P, axisZ, rake) => {
  const zF = rig.wb / 2;
  const zR = -rig.wb / 2;
  const r = rig.rR;
  for (const side of [-1, 1]) f.tube([side * 0.14, 0.92, 0.4], [side * 0.14, 0.58, -0.18], 0.04, 6, C.grey);
  f.box(0.3, 0.3, 0.42, C.dark, [0, 0.46, 0.06]);
  // fairing + graphics
  f.profileX([[0.95, 0.76], [0.9, 0.94], [0.72, 1.04], [0.45, 1.02], [0.2, 0.96], [-0.05, 0.86], [-0.16, 0.44], [0.04, 0.3], [0.34, 0.3], [0.42, 0.55], [0.62, 0.72]], 0.48, P.paint, 0, 0.04);
  f.profileX([[0.9, 0.84], [0.6, 0.8], [0.1, 0.55], [0.05, 0.6], [0.55, 0.86], [0.88, 0.9]], 0.49, C.white);
  f.box(0.3, 0.06, 0.5, C.black, [0, 0.3, 0.1]);
  f.profileX([[0.73, 1.03], [0.56, 1.19], [0.5, 1.17], [0.6, 1.02]], 0.3, 0x2c3e50);
  f.profileX([[0.46, 1.02], [0.4, 1.07], [0.15, 1.06], [-0.08, 0.93], [0.0, 0.86], [0.3, 0.9]], 0.36, P.paint, 0, 0.03);
  f.profileX([[-0.08, 0.9], [-0.46, 0.93], [-0.5, 0.88], [-0.1, 0.85]], 0.28, C.seat, 0, 0.02);
  f.profileX([[-0.44, 0.88], [-0.5, 0.96], [-1.04, 1.05], [-1.04, 0.98], [-0.62, 0.82], [-0.4, 0.8]], 0.26, P.paint, 0, 0.02);
  f.profileX([[-0.5, 0.95], [-1.0, 1.04], [-1.0, 1.01], [-0.55, 0.92]], 0.27, C.white);
  for (const side of [-1, 1]) f.tube([side * 0.12, 0.45, -0.1], [side * 0.1, r, zR], 0.04, 6, C.grey);
  f.tube([-0.12, 0.32, 0.1], [-0.19, 0.42, -0.25], 0.03, 6, C.grey);
  f.tube([-0.19, 0.42, -0.25], [-0.19, 0.5, -0.6], 0.065, 10, C.dark, 0.055);
  f.cyl(0.04, 0.04, 0.03, 8, C.chrome, [-0.19, 0.5, -0.6], [Math.PI / 2 - 0.2, 0, 0]);
  f.profileX(arcBand(zR, r, r + 0.03, r + 0.06, 1.0, 2.0, 5), 0.14, C.black);
  f.box(0.18, 0.1, 0.015, C.white, [0, 0.86, -0.98], [0.3, 0, 0]);
  for (const side of [-1, 1]) {
    f.tube([side * 0.22, 1.0, 0.62], [side * 0.3, 1.08, 0.6], 0.01, 4, C.dark);
    f.sphere(0.05, 6, 4, C.black, [side * 0.32, 1.09, 0.6], [1, 0.6, 0.35]);
    fg.box(0.11, 0.05, 0.02, C.lens, [side * 0.09, 0.86, 0.94], [0, side * 0.3, 0]);
  }
  // steering
  const yTop = 1.0;
  for (const side of [-1, 1]) {
    s.tube([side * 0.1, yTop, axisZ(yTop)], [side * 0.1, 0.55, axisZ(0.55)], 0.034, 6, C.gold);
    s.tube([side * 0.1, 0.57, axisZ(0.57)], [side * 0.1, r, zF], 0.028, 6, C.black);
    s.tube([side * 0.1, 0.96, axisZ(0.96)], [side * 0.33, 0.95, 0.36], 0.016, 6, C.dark);
  }
  s.box(0.26, 0.04, 0.08, C.dark, [0, yTop, axisZ(yTop)], [-rake, 0, 0]);
  s.profileX(arcBand(zF, r, r + 0.02, r + 0.05, 0.6, 1.9, 5), 0.13, P.paint);
  grips(s, 0.3, 0.95, 0.36);
};

const MODEL_FNS: Record<BikeModelId, ModelFn> = { scooter, street, dirt, sport };

const templates = new Map<string, BikeTemplate>();

export function getBikeTemplate(model: BikeModelId, color: number): BikeTemplate {
  const key = `${model}:${color}`;
  const hit = templates.get(key);
  if (hit) return hit;
  const rig = BIKE_RIGS[model];
  const zF = rig.wb / 2;
  const rake = Math.atan2(zF - rig.headZ, rig.headY - rig.rF);
  const forkLen = Math.hypot(zF - rig.headZ, rig.headY - rig.rF);
  const tanR = Math.tan(rake);
  const axisZ = (y: number): number => rig.headZ + (rig.headY - y) * tanR;
  const paint = new THREE.Color(color);
  const P: Palette = { paint: paint.getHex(), dark: paint.clone().multiplyScalar(0.6).getHex() };

  const f = new GeoBuilder();
  const fg = new GeoBuilder();
  const s = new GeoBuilder();
  const sg = new GeoBuilder();
  MODEL_FNS[model](f, fg, s, sg, rig, P, axisZ, rake);

  const steerM = new THREE.Matrix4().compose(
    new THREE.Vector3(0, rig.headY, rig.headZ),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -rake),
    new THREE.Vector3(1, 1, 1),
  );
  const inv = steerM.clone().invert();
  const steer = s.build().applyMatrix4(inv);
  const steerGlow = sg.build().applyMatrix4(inv);
  steer.computeBoundingSphere();
  steerGlow.computeBoundingSphere();

  const wheelOpts = {
    scooter: { rim: 0xc0c4ca, spokes: 5, spokeCol: 0xc0c4ca, solidSpokes: true },
    street: { rim: 0xc0c4ca, spokes: 5, spokeCol: 0x2a2a2e, solidSpokes: true },
    dirt: { rim: 0xc0c4ca, spokes: 12, spokeCol: 0xc8ccd2, knobby: true },
    sport: { rim: P.paint, spokes: 6, spokeCol: P.paint, solidSpokes: true },
  }[model];
  const widthR = model === 'sport' ? 0.19 : model === 'dirt' ? 0.13 : model === 'scooter' ? 0.11 : 0.11;
  const widthF = model === 'sport' ? 0.13 : model === 'dirt' ? 0.09 : model === 'scooter' ? 0.1 : 0.1;
  const wheelF = buildWheel(rig.rF, widthF, wheelOpts);
  const wheelR = buildWheel(rig.rR, widthR, { ...wheelOpts, disc: model !== 'scooter' });

  const bb = new GeoBuilder();
  bb.box(rig.tailSize[0], rig.tailSize[1], 0.03, 0xffffff, rig.tail);
  const brake = bb.build();

  const gripLocal = new THREE.Vector3(rig.grip[0], rig.grip[1], rig.grip[2]).applyMatrix4(inv);

  const tpl: BikeTemplate = {
    rig,
    rake,
    forkLen,
    frame: markShared(f.build()),
    frameGlow: markShared(fg.build()),
    steer: markShared(steer),
    steerGlow: markShared(steerGlow),
    wheelF: markShared(wheelF),
    wheelR: markShared(wheelR),
    brake: markShared(brake),
    gripLocal,
  };
  templates.set(key, tpl);
  return tpl;
}

/** Nitro flame (shared): base at origin, flame extends towards -Z. */
let flameGeo: THREE.BufferGeometry | null = null;
export function getFlameGeometry(): THREE.BufferGeometry {
  if (flameGeo) return flameGeo;
  const b = new GeoBuilder();
  const outerA = new THREE.Color(0x4aa8ff);
  const outerB = new THREE.Color(0x101860);
  const innerA = new THREE.Color(0xffffff);
  const innerB = new THREE.Color(0x2a6cff);
  const tmp = new THREE.Color();
  b.add(new THREE.ConeGeometry(0.075, 0.55, 10, 1, true), (p) => tmp.copy(outerA).lerp(outerB, Math.min(1, Math.max(0, -p.z / 0.55))).getHex(), [0, 0, -0.275], [-Math.PI / 2, 0, 0]);
  b.add(new THREE.ConeGeometry(0.04, 0.32, 8, 1, true), (p) => tmp.copy(innerA).lerp(innerB, Math.min(1, Math.max(0, -p.z / 0.32))).getHex(), [0, 0, -0.16], [-Math.PI / 2, 0, 0]);
  flameGeo = markShared(b.build());
  return flameGeo;
}
