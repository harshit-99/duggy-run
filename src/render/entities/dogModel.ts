import * as THREE from 'three';
import { GeoBuilder, markShared } from './builder';

export const DOG_COLORS = {
  tan: 0xe39236,
  tanDark: 0xb7671f,
  cream: 0xf7d9a6,
  muzzle: 0xf2c27e,
  white: 0xfffbf2,
  nose: 0x1d1a1a,
  eye: 0x1e120b,
  earInner: 0xf4a3a3,
  collar: 0xc4161f,
  bandana: 0xff3340,
  tag: 0xffc61a,
  tongue: 0xff6f8e,
  mouth: 0x8a2a3a,
};

/** Joint positions (body-pivot local unless noted). Body pivot sits at y = BODY_Y. */
export const DOG_RIG = {
  bodyY: 0.51,
  neck: [0, 0.27, 0.33] as const,
  jaw: [0, -0.02, 0.07] as const, // head local
  earL: [0.065, 0.13, -0.01] as const, // head local
  legs: [
    [0.085, -0.03, 0.17],
    [-0.085, -0.03, 0.17],
    [0.085, -0.02, -0.19],
    [-0.085, -0.02, -0.19],
  ] as const,
  upperLen: 0.24,
  tail: [0, 0.1, -0.28] as const,
  tailSeg: 0.1,
};

export interface DogGeos {
  body: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  headGlow: THREE.BufferGeometry;
  jaw: THREE.BufferGeometry;
  tongue: THREE.BufferGeometry;
  ear: THREE.BufferGeometry;
  frontUpper: THREE.BufferGeometry;
  rearUpper: THREE.BufferGeometry;
  lower: THREE.BufferGeometry;
  tail0: THREE.BufferGeometry;
  tail1: THREE.BufferGeometry;
  tail2: THREE.BufferGeometry;
}

let geos: DogGeos | null = null;

export function getDogGeos(): DogGeos {
  if (geos) return geos;
  const D = DOG_COLORS;
  const body = new GeoBuilder();
  body.sphere(0.16, 12, 9, D.tan, [0, 0.02, 0.14], [0.85, 1.0, 1.1]);
  body.cyl(0.11, 0.11, 0.3, 10, D.tan, [0, 0.03, -0.02], [Math.PI / 2, 0, 0]);
  body.sphere(0.13, 12, 9, D.tan, [0, 0.03, -0.17], [0.85, 0.95, 1.0]);
  body.sphere(0.1, 10, 6, D.cream, [0, -0.06, 0.0], [0.8, 0.55, 1.7]);
  body.sphere(0.12, 10, 8, D.white, [0, -0.01, 0.23], [0.8, 1.0, 0.7]);
  body.sphere(0.1, 10, 6, D.tanDark, [0, 0.115, -0.03], [0.75, 0.3, 2.4]);
  body.tube([0, 0.06, 0.2], [0, 0.25, 0.32], 0.085, 10, D.tan);
  body.tube([0, 0.02, 0.25], [0, 0.19, 0.35], 0.055, 8, D.white);
  // collar, tag, bandana with polka dots
  body.torus(0.083, 0.019, 6, 16, D.collar, [0, 0.16, 0.265], [Math.PI / 2 + 0.588, 0, 0]);
  body.cyl(0.024, 0.024, 0.008, 10, D.tag, [0, 0.075, 0.345], [Math.PI / 2, 0, 0]);
  body.cone(0.1, 0.15, 3, D.bandana, [0, 0.07, 0.315], [Math.PI + 0.35, 0, 0], [1, 1, 0.35]);
  for (const [x, y] of [[-0.04, 0.11], [0.04, 0.11], [0, 0.055], [0.0, 0.12]] as const) {
    body.sphere(0.011, 5, 4, D.white, [x, y, 0.335 + (0.12 - y) * 0.05], [1, 1, 0.4]);
  }

  const head = new GeoBuilder();
  head.sphere(0.12, 12, 10, D.tan, [0, 0.05, 0.0], [1.0, 0.92, 1.05]);
  head.sphere(0.06, 8, 6, D.cream, [0.055, 0.0, 0.07]);
  head.sphere(0.06, 8, 6, D.cream, [-0.055, 0.0, 0.07]);
  head.tube([0, 0.025, 0.06], [0, 0.005, 0.22], 0.062, 10, D.muzzle, 0.045);
  head.tube([0, 0.05, 0.05], [0, 0.03, 0.19], 0.035, 8, D.tan, 0.028);
  head.sphere(0.03, 8, 6, D.nose, [0, 0.03, 0.225], [1.25, 0.85, 0.9]);
  head.box(0.07, 0.02, 0.1, D.mouth, [0, -0.012, 0.13]);
  for (const side of [-1, 1]) {
    head.sphere(0.034, 10, 8, D.eye, [side * 0.058, 0.08, 0.098], [1, 1.12, 0.6], [0, side * 0.35, 0]);
    head.sphere(0.018, 6, 4, D.cream, [side * 0.05, 0.127, 0.088]);
  }
  const glow = new GeoBuilder();
  for (const side of [-1, 1]) glow.sphere(0.0105, 6, 4, 0xffffff, [side * 0.07, 0.097, 0.116]);

  const jaw = new GeoBuilder();
  jaw.tube([0, 0, -0.01], [0, -0.005, 0.13], 0.04, 8, D.muzzle, 0.03);

  const tongue = new GeoBuilder();
  tongue.sphere(1, 8, 5, D.tongue, [0, 0, 0.05], [0.032, 0.01, 0.07]);

  const ear = new GeoBuilder();
  ear.cone(0.055, 0.15, 4, D.tan, [0, 0.075, 0], [0, 0, 0], [1, 1, 0.45]);
  ear.cone(0.036, 0.1, 4, D.earInner, [0, 0.055, 0.013], [0, 0, 0], [1, 1, 0.3]);

  const L = DOG_RIG.upperLen;
  const fu = new GeoBuilder();
  fu.sphere(0.06, 8, 6, D.tan, [0, -0.02, 0]);
  fu.tube([0, 0, 0], [0, -L, 0], 0.045, 8, D.tan, 0.036);

  const ru = new GeoBuilder();
  ru.sphere(0.075, 8, 6, D.tan, [0, -0.05, 0], [0.75, 1.1, 1]);
  ru.tube([0, -0.05, 0], [0, -L, 0], 0.055, 8, D.tan, 0.036);

  const lo = new GeoBuilder();
  lo.add(new THREE.CylinderGeometry(0.028, 0.034, 0.2, 8, 2), (p) => (p.y > -0.12 ? D.tan : D.white), [0, -0.1, 0]);
  lo.sphere(0.042, 8, 6, D.white, [0, -0.215, 0.015], [1, 0.6, 1.3]);

  const S = DOG_RIG.tailSeg;
  const t0 = new GeoBuilder();
  t0.sphere(0.04, 8, 6, D.tan, [0, 0, 0]);
  t0.tube([0, 0, 0], [0, S + 0.01, 0], 0.036, 8, D.tan, 0.031);
  const t1 = new GeoBuilder();
  t1.sphere(0.031, 8, 6, D.tan, [0, 0, 0]);
  t1.tube([0, 0, 0], [0, S + 0.01, 0], 0.031, 8, D.tan, 0.026);
  const t2 = new GeoBuilder();
  t2.sphere(0.026, 8, 6, D.tan, [0, 0, 0]);
  t2.add(new THREE.CylinderGeometry(0.008, 0.026, S, 8), (p) => (p.y > S * 0.3 ? D.white : D.tan), [0, S / 2, 0]);

  geos = {
    body: markShared(body.build()),
    head: markShared(head.build()),
    headGlow: markShared(glow.build()),
    jaw: markShared(jaw.build()),
    tongue: markShared(tongue.build()),
    ear: markShared(ear.build()),
    frontUpper: markShared(fu.build()),
    rearUpper: markShared(ru.build()),
    lower: markShared(lo.build()),
    tail0: markShared(t0.build()),
    tail1: markShared(t1.build()),
    tail2: markShared(t2.build()),
  };
  return geos;
}
