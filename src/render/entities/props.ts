import * as THREE from 'three';
import { GeoBuilder, getMaterial, markShared, seeded } from './builder';
import type { ModelFactory } from './types';

let puddleMat: THREE.Material | null = null;
let decalMat: THREE.Material | null = null;

function getPuddleMaterial(): THREE.Material {
  return (puddleMat ??= markShared(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.05,
      metalness: 0.3,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    }),
  ));
}

function getDecalMaterial(): THREE.Material {
  return (decalMat ??= markShared(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    }),
  ));
}

/** Flattens any vertex below the road surface onto it (hidden undersides only). */
function clampToGround(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) < 0) pos.setY(i, 0);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Single-mesh static prop factory (geometry built once, shared by every instance). */
function single(geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean, receive: boolean): ModelFactory {
  markShared(geo);
  return () => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    return m;
  };
}

const ORANGE = 0xff6a00;
const WHITE = 0xffffff;
const RED = 0xe02020;
const YELLOW = 0xffc400;
const BLACK = 0x1a1a1a;

export function buildCone(): ModelFactory {
  const b = new GeoBuilder();
  b.box(0.45, 0.04, 0.45, 0x2a2a2e, [0, 0.02, 0]);
  const h = 0.7;
  const r0 = 0.18;
  const r1 = 0.035;
  const rAt = (y: number): number => r0 + ((r1 - r0) * (y - 0.04)) / h;
  b.cyl(r1, r0, h, 12, ORANGE, [0, 0.04 + h / 2, 0]);
  for (const [y0, y1] of [[0.3, 0.4], [0.5, 0.58]] as const) {
    b.cyl(rAt(y1) + 0.005, rAt(y0) + 0.005, y1 - y0, 12, WHITE, [0, (y0 + y1) / 2, 0]);
  }
  return single(b.build(), getMaterial('flat'), true, false);
}

function stripedBoard(b: GeoBuilder, width: number, h: number, d: number, y: number, z: number, n: number, a: number, c: number, offset: number): void {
  const w = width / n;
  for (let i = 0; i < n; i++) {
    b.box(w, h, d, (i + offset) % 2 === 0 ? a : c, [-width / 2 + w / 2 + i * w, y, z]);
  }
}

export function buildBarrier(): ModelFactory {
  const b = new GeoBuilder();
  for (const side of [-1, 1]) {
    b.box(0.1, 1.08, 0.1, 0xe8e8e8, [side * 1.22, 0.56, 0]);
    b.box(0.16, 0.08, 0.5, 0x333338, [side * 1.22, 0.04, 0]);
    b.box(0.12, 0.05, 0.12, RED, [side * 1.22, 1.08, 0]);
  }
  stripedBoard(b, 2.6, 0.22, 0.07, 0.9, 0, 8, RED, WHITE, 0);
  stripedBoard(b, 2.6, 0.2, 0.07, 0.5, 0, 8, RED, WHITE, 1);
  return single(b.build(), getMaterial('flat'), true, false);
}

export function buildCrate(variant: number): ModelFactory {
  const light = variant % 2 === 0 ? 0xd39a55 : 0xb98049;
  const dark = variant % 2 === 0 ? 0x8a5a2b : 0x6e4522;
  const mid = variant % 2 === 0 ? 0xb07636 : 0x94612f;
  const b = new GeoBuilder();
  b.box(0.92, 0.92, 0.92, light, [0, 0.5, 0]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) b.box(0.1, 1.0, 0.1, dark, [sx * 0.45, 0.5, sz * 0.45]);
  }
  for (const y of [0.05, 0.95]) {
    for (const s of [-1, 1]) {
      b.box(1.0, 0.1, 0.1, dark, [0, y, s * 0.45]);
      b.box(0.1, 0.1, 1.0, dark, [s * 0.45, y, 0]);
    }
  }
  for (const s of [-1, 1]) {
    b.box(0.09, 1.08, 0.03, mid, [0, 0.5, s * 0.47], [0, 0, s * 0.785]);
    b.box(0.03, 1.08, 0.09, mid, [s * 0.47, 0.5, 0], [s * 0.785, 0, 0]);
    for (const y of [0.36, 0.64]) {
      b.box(0.82, 0.012, 0.005, dark, [0, y, s * 0.462]);
      b.box(0.005, 0.012, 0.82, dark, [s * 0.462, y, 0]);
    }
  }
  return single(b.build(), getMaterial('flat'), true, false);
}

export function buildTrashBin(variant: number): ModelFactory {
  const col = variant % 2 === 0 ? 0x1e6fd9 : 0x1f9d4a;
  const dark = new THREE.Color(col).multiplyScalar(0.62).getHex();
  const b = new GeoBuilder();
  b.cyl(0.42, 0.36, 0.95, 4, col, [0, 0.545, 0], [0, Math.PI / 4, 0]);
  b.box(0.66, 0.06, 0.68, dark, [0, 1.05, -0.01]);
  b.box(0.6, 0.05, 0.04, dark, [0, 1.0, 0.33]);
  b.box(0.5, 0.045, 0.05, dark, [0, 0.98, -0.34]);
  for (const s of [-1, 1]) b.cyl(0.08, 0.08, 0.06, 10, BLACK, [s * 0.27, 0.08, -0.25], [0, 0, Math.PI / 2]);
  b.box(0.46, 0.17, 0.01, WHITE, [0, 0.68, 0.284], [-0.044, 0, 0]);
  b.box(0.12, 0.08, 0.012, col, [0, 0.68, 0.286], [-0.044, 0, 0.785]);
  return single(b.build(), getMaterial('flat'), true, false);
}

export function buildRoadblock(): ModelFactory {
  const b = new GeoBuilder();
  for (const side of [-1, 1]) {
    for (const zs of [-1, 1]) b.box(0.08, 1.15, 0.08, 0xd8d8d8, [side * 1.8, 0.56, zs * 0.14], [zs * 0.2, 0, 0]);
    b.box(0.1, 0.06, 0.6, 0x333338, [side * 1.8, 0.03, 0]);
    b.box(0.14, 0.1, 0.12, BLACK, [side * 1.8, 1.16, 0]);
    b.sphere(0.072, 8, 6, 0x7a4a00, [side * 1.8, 1.23, 0]);
  }
  stripedBoard(b, 4.0, 0.2, 0.05, 1.0, 0, 10, YELLOW, BLACK, 0);
  stripedBoard(b, 4.0, 0.2, 0.05, 0.68, 0, 10, YELLOW, BLACK, 1);
  stripedBoard(b, 4.0, 0.2, 0.05, 0.36, 0, 10, YELLOW, BLACK, 0);
  const geo = markShared(b.build());
  const lb = new GeoBuilder();
  lb.sphere(0.078, 8, 6, 0xffb300, [0, 0, 0]);
  const lampGeo = markShared(lb.build());
  const flat = getMaterial('flat');
  const glow = getMaterial('glow');
  return () => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(geo, flat);
    body.castShadow = true;
    g.add(body);
    const lamps = [-1, 1].map((side) => {
      const l = new THREE.Mesh(lampGeo, glow);
      l.position.set(side * 1.8, 1.23, 0);
      g.add(l);
      return l;
    });
    let t = Math.random();
    g.userData.update = (dt: number) => {
      t += dt;
      const on = t % 0.9 < 0.45;
      lamps[0].visible = on;
      lamps[1].visible = !on;
    };
    g.userData.update(0);
    return g;
  };
}

export function buildPuddle(variant: number): ModelFactory {
  const b = new GeoBuilder();
  const seed = 101 + (variant % 4) * 17;
  b.blob(1.06, 1.42, 22, 0.13, seed, 0x2b3340, 0x343c48, 0.008);
  b.blob(0.98, 1.32, 22, 0.13, seed, 0x9ccaff, 0x3d70ad, 0.012);
  const rnd = seeded(seed + 3);
  for (let i = 0; i < 2; i++) {
    b.blob(0.07, 0.32, 8, 0.1, seed + i, 0xeef7ff, 0xb8d8ff, 0.014, (rnd() - 0.5) * 0.9, (rnd() - 0.5) * 1.2);
  }
  return single(b.build(), getPuddleMaterial(), false, true);
}

export function buildPothole(variant: number): ModelFactory {
  const b = new GeoBuilder();
  const seed = 7 + (variant % 4) * 31;
  const rnd = seeded(seed);
  b.blob(0.6, 0.6, 16, 0.18, seed, 0x070707, 0x2b2b2d, 0.006);
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.2;
    const r = 0.58 + rnd() * 0.06;
    const h = 0.02 + rnd() * 0.03;
    b.box(0.16 + rnd() * 0.08, h, 0.09 + rnd() * 0.05, rnd() < 0.5 ? 0x55555a : 0x6a6a70, [Math.cos(a) * r, h / 2, Math.sin(a) * r], [rnd() * 0.2 - 0.1, -a + Math.PI / 2, rnd() * 0.2 - 0.1]);
  }
  for (let i = 0; i < 6; i++) {
    const a = rnd() * Math.PI * 2;
    const r = rnd() * 0.4;
    b.ico(0.025 + rnd() * 0.02, 0, 0x3a3a3e, [Math.cos(a) * r, 0.012, Math.sin(a) * r]);
  }
  return single(clampToGround(b.build()), getDecalMaterial(), false, true);
}

export function buildSpeedBreaker(): ModelFactory {
  const b = new GeoBuilder();
  const pts: [number, number][] = [];
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI;
    pts.push([0.4 * Math.cos(a), 0.12 * Math.sin(a)]);
  }
  const segs = 14;
  const w = 7.0 / segs;
  for (let i = 0; i < segs; i++) {
    b.profileX(pts, w, i % 2 === 0 ? 0xffd000 : BLACK, -3.5 + w / 2 + i * w);
  }
  return single(b.build(), getMaterial('flat'), false, true);
}

export function buildRamp(): ModelFactory {
  const b = new GeoBuilder();
  const slope = Math.atan2(1.2, 4.0);
  const L = Math.hypot(4.0, 1.2);
  const u = new THREE.Vector3(0, Math.sin(slope), Math.cos(slope));
  const nrm = new THREE.Vector3(0, Math.cos(slope), -Math.sin(slope));
  const low = new THREE.Vector3(0, 0, -2);
  const steel = 0x4a4f57;
  // side rails (wedges) and back wall
  for (const side of [-1, 1]) b.profileX([[-2, 0], [2, 0], [2, 1.2]], 0.1, steel, side * 1.45);
  b.box(3.0, 1.18, 0.08, steel, [0, 0.59, 1.96]);
  b.box(2.8, 0.06, 0.08, steel, [0, 0.03, -1.96]);
  // planks
  const planks = 10;
  const pl = L / planks;
  const p = new THREE.Vector3();
  for (let i = 0; i < planks; i++) {
    p.copy(low).addScaledVector(u, (i + 0.5) * pl).addScaledVector(nrm, -0.035);
    b.box(2.8, 0.06, pl - 0.015, i % 2 === 0 ? 0xd09050 : 0xb87b3f, [p.x, p.y, p.z], [-slope, 0, 0]);
  }
  // hazard stripes on the lip and top edge
  for (let i = 0; i < 8; i++) {
    const x = -1.4 + 0.175 + i * 0.35;
    p.copy(low).addScaledVector(u, 0.12).addScaledVector(nrm, 0.004);
    b.box(0.35, 0.01, 0.2, i % 2 === 0 ? YELLOW : BLACK, [x, p.y, p.z], [-slope, 0, 0]);
    p.copy(low).addScaledVector(u, L - 0.12).addScaledVector(nrm, 0.004);
    b.box(0.35, 0.01, 0.2, i % 2 === 0 ? RED : WHITE, [x, p.y, p.z], [-slope, 0, 0]);
  }
  // chevron arrows pointing up the ramp (+Z)
  const arm = 0.62;
  const phi = 0.95;
  for (const s0 of [1.0, 1.9, 2.8]) {
    for (const side of [-1, 1]) {
      const dx = side * (arm / 2) * Math.sin(phi);
      const ds = -(arm / 2) * Math.cos(phi);
      p.copy(low).addScaledVector(u, s0 + ds).addScaledVector(nrm, 0.008);
      p.x += dx;
      b.box(0.13, 0.012, arm, 0xffd000, [p.x, p.y, p.z], [-slope, -side * phi, 0]);
    }
  }
  return single(clampToGround(b.build()), getMaterial('flat'), true, true);
}
