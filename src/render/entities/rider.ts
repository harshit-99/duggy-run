import * as THREE from 'three';
import { clamp } from '../../core/math';
import { GeoBuilder, getMaterial, markShared } from './builder';

export const RIDER_COLORS = {
  jacket: 0xe63946,
  jacketDark: 0xa82432,
  stripe: 0xffffff,
  jeans: 0x2f5fa8,
  glove: 0x26262b,
  shoe: 0xf6f6f6,
  sole: 0xe63946,
  pack: 0xffb703,
  packDark: 0xd48800,
  strap: 0x2b2b30,
  visor: 0x16212d,
};

export const ARM_L1 = 0.33;
export const ARM_L2 = 0.31;
export const LEG_L1 = 0.44;
export const LEG_L2 = 0.42;
/** Shoulder joint in torso-pivot space (x mirrored). */
export const SHOULDER: readonly [number, number, number] = [0.22, 0.52, 0];
/** Neck (head pivot) in torso-pivot space. */
export const NECK: readonly [number, number, number] = [0, 0.6, 0.02];

interface RiderGeos {
  torso: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  foreArm: THREE.BufferGeometry;
  thigh: THREE.BufferGeometry;
  shin: THREE.BufferGeometry;
  shoe: THREE.BufferGeometry;
}

let riderGeos: RiderGeos | null = null;

export function getRiderGeos(): RiderGeos {
  if (riderGeos) return riderGeos;
  const R = RIDER_COLORS;
  const t = new GeoBuilder();
  t.box(0.36, 0.2, 0.3, R.jeans, [0, 0.02, -0.01]);
  t.box(0.37, 0.04, 0.31, R.strap, [0, 0.12, -0.01]);
  t.cyl(0.21, 0.19, 0.46, 8, R.jacket, [0, 0.36, 0], [0, Math.PI / 8, 0], [1, 1, 0.68]);
  t.cyl(0.216, 0.21, 0.05, 8, R.stripe, [0, 0.44, 0], [0, Math.PI / 8, 0], [1, 1, 0.7]);
  t.sphere(0.105, 8, 6, R.jacket, [0.19, 0.53, 0]);
  t.sphere(0.105, 8, 6, R.jacket, [-0.19, 0.53, 0]);
  t.cyl(0.09, 0.1, 0.06, 8, R.jacketDark, [0, 0.6, 0.0]);
  t.cyl(0.06, 0.06, 0.08, 8, R.strap, [0, 0.64, 0.01]);
  t.box(0.02, 0.38, 0.01, R.jacketDark, [0, 0.36, 0.143]);
  // backpack (very visible from the chase camera)
  t.box(0.32, 0.34, 0.14, R.pack, [0, 0.37, -0.2]);
  t.cyl(0.16, 0.16, 0.14, 8, R.pack, [0, 0.54, -0.2], [Math.PI / 2, 0, 0], [1, 0.45, 1]);
  t.box(0.24, 0.12, 0.04, R.packDark, [0, 0.28, -0.285]);
  t.box(0.33, 0.035, 0.145, 0xe8e8e8, [0, 0.45, -0.2]);
  t.box(0.05, 0.03, 0.3, R.strap, [0.11, 0.57, -0.05]);
  t.box(0.05, 0.03, 0.3, R.strap, [-0.11, 0.57, -0.05]);

  const ua = new GeoBuilder();
  ua.sphere(0.078, 8, 6, R.jacket, [0, 0, 0]);
  ua.cyl(0.068, 0.06, ARM_L1, 8, R.jacket, [0, -ARM_L1 / 2, 0]);
  ua.cyl(0.07, 0.07, 0.04, 8, R.stripe, [0, -0.08, 0]);

  const fa = new GeoBuilder();
  fa.sphere(0.06, 8, 6, R.jacket, [0, 0, 0]);
  fa.cyl(0.058, 0.05, 0.25, 8, R.jacket, [0, -0.125, 0]);
  fa.cyl(0.06, 0.06, 0.04, 8, R.jacketDark, [0, -0.25, 0]);
  fa.box(0.09, 0.11, 0.11, R.glove, [0, -ARM_L2, 0]);

  const th = new GeoBuilder();
  th.sphere(0.092, 8, 6, R.jeans, [0, 0, 0]);
  th.cyl(0.092, 0.078, LEG_L1, 8, R.jeans, [0, -LEG_L1 / 2, 0]);
  th.sphere(0.08, 8, 6, R.jeans, [0, -LEG_L1, 0]);

  const sh = new GeoBuilder();
  sh.cyl(0.074, 0.062, LEG_L2 - 0.04, 8, R.jeans, [0, -(LEG_L2 - 0.04) / 2, 0]);
  sh.cyl(0.068, 0.068, 0.06, 8, R.shoe, [0, -LEG_L2 + 0.03, 0]);

  const so = new GeoBuilder();
  so.box(0.12, 0.1, 0.25, R.shoe, [0, -0.03, 0.05]);
  so.box(0.125, 0.03, 0.26, R.sole, [0, -0.085, 0.05]);
  so.box(0.1, 0.02, 0.08, R.sole, [0, 0.0, 0.13]);

  riderGeos = {
    torso: markShared(t.build()),
    upperArm: markShared(ua.build()),
    foreArm: markShared(fa.build()),
    thigh: markShared(th.build()),
    shin: markShared(sh.build()),
    shoe: markShared(so.build()),
  };
  return riderGeos;
}

const helmets = new Map<number, THREE.BufferGeometry>();

/** Helmet (bike paint colour + white stripe + tinted visor), origin at the neck. */
export function getHelmetGeo(color: number): THREE.BufferGeometry {
  const hit = helmets.get(color);
  if (hit) return hit;
  const b = new GeoBuilder();
  const cy = 0.14;
  b.sphere(0.165, 14, 10, color, [0, cy, 0]);
  b.add(new THREE.SphereGeometry(0.168, 3, 8, Math.PI / 2 - 0.16, 0.32, 0, 1.55), 0xffffff, [0, cy, 0]);
  b.add(new THREE.SphereGeometry(0.168, 3, 8, (3 * Math.PI) / 2 - 0.16, 0.32, 0, 1.9), 0xffffff, [0, cy, 0]);
  b.add(new THREE.SphereGeometry(0.173, 12, 4, Math.PI / 2 - 0.85, 1.7, 0.95, 0.62), RIDER_COLORS.visor, [0, cy, 0]);
  b.box(0.2, 0.08, 0.08, color, [0, 0.05, 0.12]);
  b.box(0.06, 0.012, 0.01, 0xffffff, [0.05, 0.2, 0.172], [0, 0.3, 0]);
  const g = markShared(b.build());
  helmets.set(color, g);
  return g;
}

export interface Limb {
  upper: THREE.Group;
  lower: THREE.Group;
  l1: number;
  l2: number;
}

export function makeLimb(upperGeo: THREE.BufferGeometry, lowerGeo: THREE.BufferGeometry, l1: number, l2: number): Limb {
  const mat = getMaterial('smooth');
  const upper = new THREE.Group();
  const lower = new THREE.Group();
  const um = new THREE.Mesh(upperGeo, mat);
  const lm = new THREE.Mesh(lowerGeo, mat);
  um.castShadow = lm.castShadow = true;
  upper.add(um);
  lower.position.set(0, -l1, 0);
  lower.add(lm);
  upper.add(lower);
  return { upper, lower, l1, l2 };
}

const DOWN = new THREE.Vector3(0, -1, 0);
const _dir = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _up = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _low = new THREE.Vector3();
const _qi = new THREE.Quaternion();

/** Analytic two-bone IK. `root`, `target`, `pole` are in the limb's parent space. */
export function solveLimb(limb: Limb, root: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3): void {
  limb.upper.position.copy(root);
  _dir.subVectors(target, root);
  let dist = _dir.length();
  if (dist < 1e-5) {
    _dir.set(0, -1, 0);
    dist = 1e-5;
  } else {
    _dir.divideScalar(dist);
  }
  const { l1, l2 } = limb;
  const d = clamp(dist, Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _pole.copy(pole).addScaledVector(_dir, -pole.dot(_dir));
  if (_pole.lengthSq() < 1e-8) {
    _pole.set(0, 0, 1).addScaledVector(_dir, -_dir.z);
    if (_pole.lengthSq() < 1e-8) _pole.set(1, 0, 0);
  }
  _pole.normalize();
  _up.copy(_dir).multiplyScalar(cosA).addScaledVector(_pole, sinA);
  _elbow.copy(root).addScaledVector(_up, l1);
  _low.copy(root).addScaledVector(_dir, d).sub(_elbow).normalize();
  limb.upper.quaternion.setFromUnitVectors(DOWN, _up);
  _qi.copy(limb.upper.quaternion).invert();
  _low.applyQuaternion(_qi);
  limb.lower.quaternion.setFromUnitVectors(DOWN, _low);
}
