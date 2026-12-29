import * as THREE from 'three';
import { GeoBuilder, getMaterial, markShared } from './builder';
import type { ModelFactory } from './types';

type P2 = [number, number];
type Seg = [number, number, number, number]; // z0, y0, z1, y1

const TRIM = 0x2e2e33;
const CHROME = 0xd0d4da;
const GLASS = 0x26394a;
const HEAD = 0xfff3c4;
const TAIL = 0xc81e1e;
const TYRE = 0x1e1e20;

export const CAR_COLORS = [
  0xe53935, 0x1e88e5, 0xf5f5f5, 0xb0bec5, 0xfb8c00, 0x43a047,
  0x8e24aa, 0x00acc1, 0x9c2a2a, 0x37474f, 0xec407a, 0x7cb342,
];
export const CAR_TYPES = ['hatchback', 'sedan', 'suv', 'taxi'] as const;

interface AxleSpec {
  geo: THREE.BufferGeometry;
  r: number;
  z: number;
}

function axleGeo(r: number, width: number, xs: number[], hub: number): THREE.BufferGeometry {
  const b = new GeoBuilder();
  for (const x of xs) {
    const sx = x >= 0 ? 1 : -1;
    b.cyl(r, r, width, 14, TYRE, [x, 0, 0], [0, 0, Math.PI / 2]);
    b.cyl(r * 0.62, r * 0.62, 0.012, 10, hub, [x + (sx * width) / 2, 0, 0], [0, 0, Math.PI / 2]);
    b.box(0.014, r * 1.05, 0.07, TRIM, [x + sx * (width / 2 + 0.006), 0, 0]);
    b.box(0.014, 0.07, r * 1.05, TRIM, [x + sx * (width / 2 + 0.006), 0, 0]);
  }
  return b.build();
}

function arch(b: GeoBuilder, x: number, z: number, cy: number, R: number): void {
  b.add(new THREE.CylinderGeometry(R, R, 0.01, 12, 1, false, 0, Math.PI), 0x18181a, [x, cy, z], [0, 0, Math.PI / 2]);
}

function vehicleFactory(body: THREE.BufferGeometry, glow: THREE.BufferGeometry | null, axles: AxleSpec[]): ModelFactory {
  markShared(body);
  if (glow) markShared(glow);
  for (const a of axles) markShared(a.geo);
  const gloss = getMaterial('gloss');
  const glowMat = getMaterial('glow');
  const flat = getMaterial('flat');
  return () => {
    const g = new THREE.Group();
    const bm = new THREE.Mesh(body, gloss);
    bm.castShadow = true;
    g.add(bm);
    if (glow) g.add(new THREE.Mesh(glow, glowMat));
    const wheels = axles.map((a) => {
      const m = new THREE.Mesh(a.geo, flat);
      m.position.set(0, a.r, a.z);
      g.add(m);
      return m;
    });
    g.userData.update = (dt: number, speed = 0) => {
      if (!speed) return;
      for (let i = 0; i < wheels.length; i++) {
        wheels[i].rotation.x = (wheels[i].rotation.x + (speed * dt) / axles[i].r) % (Math.PI * 2);
      }
    };
    return g;
  };
}

interface CarDef {
  half: number;
  r: number;
  axle: number;
  lower: P2[];
  cabin: P2[];
  roof: P2[];
  pA: Seg;
  pB: Seg;
  pC: Seg;
  lightY: number;
  tailY: number;
  bumperY: number;
  mirror: P2;
}

const CAR_DEFS: CarDef[] = [
  {
    half: 1.93, r: 0.3, axle: 1.25,
    lower: [[-1.93, 0.3], [-1.93, 0.86], [-1.84, 0.92], [0.85, 0.92], [1.82, 0.8], [1.93, 0.66], [1.93, 0.3]],
    cabin: [[-1.84, 0.9], [-1.74, 1.38], [0.1, 1.42], [0.88, 0.9]],
    roof: [[-1.78, 1.36], [-1.74, 1.45], [0.1, 1.46], [0.22, 1.38]],
    pA: [0.86, 0.92, 0.12, 1.42], pB: [-0.6, 0.92, -0.6, 1.42], pC: [-1.84, 0.92, -1.75, 1.4],
    lightY: 0.72, tailY: 0.8, bumperY: 0.36, mirror: [0.62, 1.0],
  },
  {
    half: 2.12, r: 0.31, axle: 1.35,
    lower: [[-2.12, 0.3], [-2.12, 0.84], [-2.02, 0.94], [-1.25, 0.96], [1.0, 0.94], [2.02, 0.8], [2.12, 0.64], [2.12, 0.3]],
    cabin: [[-1.3, 0.94], [-0.92, 1.4], [0.3, 1.42], [1.02, 0.94]],
    roof: [[-0.96, 1.38], [-0.9, 1.46], [0.3, 1.47], [0.42, 1.39]],
    pA: [1.0, 0.95, 0.32, 1.42], pB: [-0.3, 0.95, -0.3, 1.42], pC: [-1.28, 0.95, -0.93, 1.4],
    lightY: 0.72, tailY: 0.82, bumperY: 0.36, mirror: [0.78, 1.02],
  },
  {
    half: 2.12, r: 0.36, axle: 1.38,
    lower: [[-2.12, 0.4], [-2.12, 1.02], [-2.06, 1.07], [1.05, 1.07], [2.04, 0.98], [2.12, 0.88], [2.12, 0.4]],
    cabin: [[-2.06, 1.05], [-2.0, 1.5], [0.45, 1.53], [1.08, 1.05]],
    roof: [[-2.04, 1.48], [-2.0, 1.56], [0.45, 1.57], [0.56, 1.49]],
    pA: [1.06, 1.06, 0.47, 1.53], pB: [-0.45, 1.06, -0.45, 1.53], pC: [-2.05, 1.06, -2.0, 1.52],
    lightY: 0.9, tailY: 0.95, bumperY: 0.46, mirror: [0.85, 1.15],
  },
  {
    half: 2.0, r: 0.29, axle: 1.25,
    lower: [[-2.0, 0.3], [-2.0, 0.8], [-1.9, 0.9], [-1.25, 0.92], [0.95, 0.92], [1.9, 0.84], [2.0, 0.7], [2.0, 0.3]],
    cabin: [[-1.25, 0.91], [-0.95, 1.34], [0.35, 1.36], [0.95, 0.91]],
    roof: [[-0.98, 1.32], [-0.92, 1.4], [0.35, 1.41], [0.46, 1.33]],
    pA: [0.94, 0.92, 0.36, 1.36], pB: [-0.3, 0.92, -0.3, 1.36], pC: [-1.24, 0.92, -0.95, 1.34],
    lightY: 0.7, tailY: 0.78, bumperY: 0.36, mirror: [0.72, 0.98],
  },
];

/** type: 0 hatchback, 1 sedan, 2 small SUV, 3 taxi (black/yellow "kaali-peeli"). */
export function buildCar(type: number, paint: number): ModelFactory {
  const d = CAR_DEFS[type];
  const taxi = type === 3;
  const suv = type === 2;
  const lowerCol = taxi ? 0x1c1c1e : paint;
  const upperCol = taxi ? 0xffcc00 : paint;
  const bumperCol = taxi ? CHROME : TRIM;
  const b = new GeoBuilder();
  const gl = new GeoBuilder();
  const front = d.half + 0.05;
  b.profileX(d.lower, 1.7, lowerCol, 0, 0.05);
  b.profileX(d.cabin, 1.5, GLASS);
  b.profileX(d.roof, 1.54, upperCol, 0, 0.02);
  const belt = d.lower.reduce((m, p) => Math.max(m, p[1]), 0);
  for (const side of [-1, 1]) {
    const x = side * 0.745;
    b.tube([x, d.pA[1], d.pA[0]], [x, d.pA[3], d.pA[2]], 0.045, 6, upperCol);
    b.tube([x, d.pB[1], d.pB[0]], [x, d.pB[3], d.pB[2]], 0.035, 6, upperCol);
    b.tube([x, d.pC[1], d.pC[0]], [x, d.pC[3], d.pC[2]], 0.06, 6, upperCol);
    b.box(0.05, 0.08, 0.13, upperCol, [side * 0.875, d.mirror[1], d.mirror[0]]);
    b.box(0.06, 0.03, 0.05, TRIM, [side * 0.84, d.mirror[1] - 0.03, d.mirror[0]]);
    const lowY = d.lower[0][1] + 0.12;
    b.box(0.006, belt - 0.06 - lowY, 0.012, TRIM, [side * 0.852, (belt - 0.06 + lowY) / 2, d.pB[0]]);
    b.box(0.012, 0.025, 0.1, CHROME, [side * 0.853, belt - 0.12, d.pB[0] + 0.3]);
    b.box(0.012, 0.025, 0.1, CHROME, [side * 0.853, belt - 0.12, d.pB[0] - 0.5]);
    for (const z of [d.axle, -d.axle]) arch(b, side * 0.853, z, d.r, d.r + 0.06);
    gl.box(0.32, 0.1, 0.02, HEAD, [side * 0.55, d.lightY, front + 0.005]);
    gl.box(0.3, 0.1, 0.02, TAIL, [side * 0.6, d.tailY, -front - 0.005]);
  }
  for (const s of [-1, 1]) {
    b.box(1.74, 0.16, 0.14, bumperCol, [0, d.bumperY, s * (front + 0.03)]);
    b.box(0.4, 0.11, 0.01, taxi && s < 0 ? 0xffcc00 : 0xf5f5f5, [0, d.bumperY, s * (front + 0.105)]);
  }
  b.box(0.8, 0.14, 0.02, TRIM, [0, d.lightY - 0.03, front + 0.005]);
  if (suv) {
    for (const side of [-1, 1]) b.box(0.04, 0.04, 2.2, TRIM, [side * 0.65, 1.6, -0.8]);
    b.box(1.74, 0.14, 1.8, 0x34343a, [0, 0.48, 0]);
    b.cyl(0.3, 0.3, 0.12, 14, TYRE, [0, 0.82, -front - 0.07], [Math.PI / 2, 0, 0]);
    b.cyl(0.16, 0.16, 0.125, 10, paint, [0, 0.82, -front - 0.07], [Math.PI / 2, 0, 0]);
  }
  if (taxi) {
    b.box(0.5, 0.13, 0.22, 0xffcc00, [0, 1.5, -0.3]);
    b.box(0.51, 0.035, 0.225, 0x111111, [0, 1.5, -0.3]);
    b.box(1.72, 0.05, 3.2, 0xffcc00, [0, belt - 0.2, -0.1]);
  }
  const hub = taxi ? CHROME : 0xbfc5cc;
  const w = suv ? 0.22 : 0.2;
  const wx = suv ? 0.75 : 0.76;
  const axle = markShared(axleGeo(d.r, w, [-wx, wx], hub));
  return vehicleFactory(b.build(), gl.build(), [
    { geo: axle, r: d.r, z: d.axle },
    { geo: axle, r: d.r, z: -d.axle },
  ]);
}

const AUTO_LOOKS = [
  { lower: 0x1f9e3d, upper: 0xffd21a, canopy: 0x1b1b1d },
  { lower: 0x1c1c1e, upper: 0xffd21a, canopy: 0xffc400 },
  { lower: 0xffd21a, upper: 0x1f9e3d, canopy: 0x1b1b1d },
];

/** Classic green/yellow auto-rickshaw with a black canopy (variants: Mumbai black/yellow, yellow/green). */
export function buildAutoRickshaw(variant: number): ModelFactory {
  const look = AUTO_LOOKS[variant % AUTO_LOOKS.length];
  const green = look.lower;
  const yellow = look.upper;
  const canopy = look.canopy;
  const seat = 0x6b3e26;
  const b = new GeoBuilder();
  const gl = new GeoBuilder();
  // tub + rear panels
  b.box(1.3, 0.4, 2.0, green, [0, 0.5, -0.25]);
  b.box(1.32, 0.3, 0.55, yellow, [0, 0.85, -1.0]);
  b.box(1.32, 0.06, 2.02, yellow, [0, 0.72, -0.25]);
  // front cowl
  b.profileX([[0.7, 0.45], [1.25, 0.5], [1.33, 0.62], [1.22, 1.0], [1.0, 1.12], [0.72, 1.1]], 0.72, green, 0, 0.04);
  b.profileX([[0.98, 1.12], [1.22, 1.0], [1.27, 0.86], [0.8, 0.86], [0.78, 1.1]], 0.8, yellow);
  b.box(0.6, 0.06, 0.25, TRIM, [0, 1.1, 0.78]);
  // windscreen + canopy
  b.box(0.9, 0.55, 0.03, GLASS, [0, 1.38, 0.97], [-0.12, 0, 0]);
  b.box(0.96, 0.04, 0.05, canopy, [0, 1.1, 1.0]);
  b.profileX([[0.98, 1.62], [0.92, 1.76], [-1.28, 1.78], [-1.32, 1.66], [-1.3, 1.0], [-1.22, 1.0], [-1.22, 1.62]], 1.38, canopy, 0, 0.0);
  for (const side of [-1, 1]) {
    b.box(0.03, 0.22, 1.5, canopy, [side * 0.68, 1.6, -0.5]);
    b.tube([side * 0.5, 0.95, 0.95], [side * 0.55, 1.66, 0.92], 0.025, 6, canopy);
    b.tube([side * 0.66, 0.95, -0.15], [side * 0.66, 1.66, -0.15], 0.025, 6, canopy);
    gl.box(0.07, 0.05, 0.02, TAIL, [side * 0.55, 0.62, -1.265]);
    gl.box(0.06, 0.05, 0.02, 0xffa21a, [side * 0.3, 0.9, 1.27]);
  }
  // seats, handlebar, details
  b.box(0.5, 0.12, 0.35, seat, [0, 0.88, 0.45]);
  b.box(1.2, 0.14, 0.5, seat, [0, 0.86, -0.75]);
  b.box(1.2, 0.45, 0.1, seat, [0, 1.15, -1.12]);
  b.tube([-0.32, 1.14, 0.8], [0.32, 1.14, 0.8], 0.018, 6, TRIM);
  b.tube([0, 0.95, 1.0], [0, 1.14, 0.82], 0.025, 6, TRIM);
  b.box(0.3, 0.12, 0.01, yellow, [0, 0.55, -1.26]);
  b.box(0.6, 0.18, 0.3, TRIM, [0, 0.35, -1.05]);
  // front fork + mudguard
  for (const side of [-1, 1]) b.tube([side * 0.08, 0.55, 1.08], [side * 0.08, 0.22, 1.0], 0.022, 6, TRIM);
  const guard: P2[] = [];
  for (let i = 0; i <= 6; i++) {
    const a = 0.3 + (i / 6) * 2.3;
    guard.push([1.0 + Math.cos(a) * 0.29, 0.22 + Math.sin(a) * 0.29]);
  }
  for (let i = 6; i >= 0; i--) {
    const a = 0.3 + (i / 6) * 2.3;
    guard.push([1.0 + Math.cos(a) * 0.25, 0.22 + Math.sin(a) * 0.25]);
  }
  b.profileX(guard, 0.16, TRIM);
  gl.cyl(0.075, 0.075, 0.02, 12, HEAD, [0, 0.78, 1.32], [Math.PI / 2, 0, 0]);
  const fr = markShared(axleGeo(0.22, 0.12, [0], 0xbfc5cc));
  const rr = markShared(axleGeo(0.22, 0.13, [-0.6, 0.6], 0xbfc5cc));
  return vehicleFactory(b.build(), gl.build(), [
    { geo: fr, r: 0.22, z: 1.0 },
    { geo: rr, r: 0.22, z: -0.8 },
  ]);
}

/** Red/white city bus, doors on the +X (left) side. */
export function buildBus(variant: number): ModelFactory {
  const lowerCol = [0xd62828, 0x1565c0, 0x2e7d32][variant % 3];
  const upperCol = 0xf7f3e8;
  const b = new GeoBuilder();
  const gl = new GeoBuilder();
  b.box(2.48, 1.3, 9.9, lowerCol, [0, 0.95, 0]);
  b.box(2.48, 1.5, 9.9, upperCol, [0, 2.35, 0]);
  b.box(2.36, 0.1, 9.6, 0xdcdcdc, [0, 3.15, 0]);
  b.box(1.5, 0.16, 2.6, 0xcfd3d8, [0, 3.28, -1.0]);
  b.box(2.5, 0.08, 9.92, lowerCol, [0, 2.95, 0]);
  b.box(2.5, 0.06, 9.92, 0xffc400, [0, 1.6, 0]);
  const windows = [-4.0, -2.8, -1.6, -0.4, 0.8, 2.0, 3.2];
  for (const side of [-1, 1]) {
    for (const z of windows) {
      if (side > 0 && z > 2.5) continue;
      b.box(0.02, 0.85, 1.0, GLASS, [side * 1.245, 2.3, z]);
    }
    for (const z of [3.3, -3.0]) arch(b, side * 1.243, z, 0.5, 0.62);
    gl.box(0.35, 0.18, 0.02, HEAD, [side * 0.85, 0.85, 4.96]);
    gl.box(0.22, 0.3, 0.02, TAIL, [side * 0.98, 0.9, -4.96]);
  }
  b.box(0.02, 2.2, 0.95, GLASS, [1.245, 1.5, 3.05]);
  b.box(0.025, 2.25, 0.04, TRIM, [1.25, 1.5, 3.05]);
  b.box(2.2, 1.25, 0.02, GLASS, [0, 2.2, 4.955]);
  b.box(2.0, 0.75, 0.02, GLASS, [0, 2.45, -4.955]);
  for (const s of [-1, 1]) {
    b.box(2.5, 0.25, 0.15, TRIM, [0, 0.42, s * 5.0]);
    b.box(0.5, 0.14, 0.01, s > 0 ? 0xf5f5f5 : 0xffcc00, [0, 0.62, s * 4.96]);
  }
  b.box(1.0, 0.25, 0.02, TRIM, [0, 1.1, 4.96]);
  gl.box(1.7, 0.26, 0.02, 0xffa000, [0, 2.98, 4.96]);
  gl.box(0.02, 0.18, 0.9, 0xffa000, [1.247, 2.82, 3.05]);
  const axle = markShared(axleGeo(0.5, 0.26, [-1.12, 1.12], 0xbfc5cc));
  return vehicleFactory(b.build(), gl.build(), [
    { geo: axle, r: 0.5, z: 3.3 },
    { geo: axle, r: 0.5, z: -3.0 },
  ]);
}
