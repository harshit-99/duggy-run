import * as THREE from 'three';
import { GeoBuilder, getMaterial, markShared, seeded } from './builder';
import type { ModelFactory } from './types';

const COW_LOOKS = [
  { base: 0xf4f1ea, patch: 0x7a4a26, face: 0xf4f1ea, horn: 0xff7a1a },
  { base: 0xf2efe8, patch: 0x2b2b2b, face: 0xf2efe8, horn: 0x2a7bff },
  { base: 0xc98a4b, patch: 0xf4f1ea, face: 0xf4f1ea, horn: 0xe23a3a },
];

/** Indian zebu cow (hump, painted horns, bell). Legs walk and the tail swishes via userData.update. */
export function buildCow(variant: number): ModelFactory {
  const look = COW_LOOKS[variant % COW_LOOKS.length];
  const rnd = seeded(77 + variant * 13);
  const b = new GeoBuilder();
  const { base, patch, face, horn } = look;
  // body + hump + neck + head
  b.sphere(1, 12, 9, base, [0, 1.02, -0.05], [0.31, 0.3, 0.72]);
  b.sphere(0.16, 8, 6, base, [0, 1.3, 0.42], [0.8, 1.0, 1.2]);
  b.sphere(0.2, 8, 6, base, [0, 0.88, 0.6], [0.3, 0.75, 0.7]);
  b.tube([0, 1.08, 0.55], [0, 1.18, 0.85], 0.17, 8, base);
  b.tube([0, 1.26, 0.86], [0, 1.0, 1.1], 0.12, 8, face, 0.095);
  b.sphere(0.09, 8, 6, 0xd8a3a0, [0, 0.97, 1.13], [1, 0.8, 0.9]);
  for (const s of [-1, 1]) {
    b.sphere(0.014, 4, 3, 0x3a2020, [s * 0.035, 0.97, 1.205]);
    b.sphere(0.026, 6, 4, 0x111111, [s * 0.095, 1.19, 0.97]);
    b.cone(0.06, 0.24, 6, base, [s * 0.26, 1.2, 0.88], [0, 0, -s * (Math.PI / 2 + 0.25)], [1, 1, 0.5]);
    b.cone(0.035, 0.16, 6, 0xe8a0a0, [s * 0.25, 1.2, 0.895], [0, 0, -s * (Math.PI / 2 + 0.25)], [1, 1, 0.3]);
    b.tube([s * 0.07, 1.31, 0.86], [s * 0.11, 1.42, 0.85], 0.03, 6, 0xe8dcc0, 0.022);
    b.tube([s * 0.11, 1.42, 0.85], [s * 0.13, 1.5, 0.82], 0.022, 6, horn, 0.008);
  }
  // collar + bell
  b.torus(0.18, 0.016, 4, 12, 0xd42020, [0, 1.13, 0.7], [-0.32, 0, 0]);
  b.cone(0.05, 0.08, 8, 0xffc61a, [0, 0.92, 0.8]);
  b.sphere(0.02, 6, 4, 0xb8860b, [0, 0.875, 0.8]);
  // patches on the flanks
  const nPatch = variant % 3 === 2 ? 3 : 5;
  for (let i = 0; i < nPatch; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const y = 0.92 + rnd() * 0.3;
    const z = -0.6 + rnd() * 1.0;
    const k = 1 - ((y - 1.02) / 0.3) ** 2 - ((z + 0.05) / 0.72) ** 2;
    const x = side * 0.31 * Math.sqrt(Math.max(0.05, k)) - side * 0.01;
    b.sphere(1, 8, 6, patch, [x, y, z], [0.06, 0.1 + rnd() * 0.08, 0.14 + rnd() * 0.12]);
  }
  b.sphere(1, 8, 6, patch, [0, 1.3, -0.2 + rnd() * 0.3], [0.2, 0.05, 0.2]);
  const bodyGeo = markShared(b.build());

  const lb = new GeoBuilder();
  lb.tube([0, 0.05, 0], [0, -0.74, 0], 0.075, 7, base, 0.05);
  lb.sphere(0.06, 6, 4, base, [0, -0.4, 0.01]);
  lb.cyl(0.055, 0.06, 0.07, 8, 0x2a2420, [0, -0.785, 0]);
  const legGeo = markShared(lb.build());

  const tb = new GeoBuilder();
  tb.tube([0, 0, 0], [0, -0.6, -0.06], 0.025, 5, base, 0.015);
  tb.sphere(0.05, 6, 5, 0x3a2a20, [0, -0.64, -0.065], [0.8, 1.6, 0.8]);
  const tailGeo = markShared(tb.build());

  const mat = getMaterial('flat');
  const legPos = [
    [0.17, 0.82, 0.48],
    [-0.17, 0.82, 0.48],
    [0.17, 0.82, -0.5],
    [-0.17, 0.82, -0.5],
  ];
  return () => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, mat);
    body.castShadow = true;
    g.add(body);
    const legs = legPos.map((p) => {
      const m = new THREE.Mesh(legGeo, mat);
      m.position.set(p[0], p[1], p[2]);
      m.castShadow = true;
      g.add(m);
      return m;
    });
    const tail = new THREE.Mesh(tailGeo, mat);
    tail.position.set(0, 1.2, -0.76);
    g.add(tail);
    let phase = Math.random() * Math.PI * 2;
    let t = Math.random() * 10;
    let amp = 0;
    g.userData.update = (dt: number, speed = 0) => {
      t += dt;
      const moving = speed > 0.05;
      amp += ((moving ? Math.min(0.38, 0.18 + speed * 0.06) : 0) - amp) * (1 - Math.exp(-6 * dt));
      if (moving) phase += dt * speed * 3.0;
      const a = Math.sin(phase) * amp;
      legs[0].rotation.x = a;
      legs[3].rotation.x = a;
      legs[1].rotation.x = -a;
      legs[2].rotation.x = -a;
      tail.rotation.z = moving ? 0.38 * Math.sin(t * 2.6) : 0.25 * Math.sin(t * 1.8) * Math.max(0, Math.sin(t * 0.45));
      tail.rotation.x = 0.12 + 0.06 * Math.sin(t * 1.3);
    };
    return g;
  };
}

const FRUITS = [
  { col: 0xff8c1a, r: 0.085, kind: 'round' },
  { col: 0xe8202a, r: 0.08, kind: 'round' },
  { col: 0x7ccf3a, r: 0.08, kind: 'round' },
  { col: 0xffd93b, r: 0.07, kind: 'banana' },
  { col: 0x7b2d8e, r: 0.06, kind: 'round' },
] as const;

const UMBRELLA_COLS = [
  [0xff3b3b, 0xffd31a, 0x2f8cff, 0x2ecc71],
  [0xff6f00, 0xffffff, 0x8e24aa, 0xffffff],
  [0x00acc1, 0xffd31a, 0xff3b3b, 0xffffff],
];

/** Wooden thela with a colourful fruit pile and a beach umbrella (umbrella flagged ignoreBounds). */
export function buildFruitCart(variant: number): ModelFactory {
  const rnd = seeded(500 + variant * 7);
  const wood = 0x9c6a3c;
  const dark = 0x6e4524;
  const b = new GeoBuilder();
  b.box(1.1, 0.08, 1.6, wood, [0, 0.7, 0.05]);
  for (const s of [-1, 1]) {
    b.box(1.12, 0.1, 0.05, dark, [0, 0.79, 0.05 + s * 0.8]);
    b.box(0.05, 0.1, 1.6, dark, [s * 0.55, 0.79, 0.05]);
    b.box(0.08, 0.08, 1.7, dark, [s * 0.4, 0.62, 0.0]);
    // wheels
    const x = s * 0.6;
    b.torus(0.33, 0.03, 4, 16, dark, [x, 0.36, 0], [0, Math.PI / 2, 0]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.box(0.025, 0.3, 0.03, wood, [x, 0.36 + Math.cos(a) * 0.16, Math.sin(a) * 0.16], [a, 0, 0]);
    }
    b.cyl(0.05, 0.05, 0.08, 8, dark, [x, 0.36, 0], [0, 0, Math.PI / 2]);
    b.tube([s * 0.45, 0.7, -0.72], [s * 0.45, 0.82, -0.95], 0.025, 6, dark);
  }
  b.cyl(0.025, 0.025, 1.2, 6, dark, [0, 0.36, 0], [0, 0, Math.PI / 2]);
  b.tube([0, 0.66, 0.8], [0, 0.0, 0.85], 0.03, 6, dark);
  // fruit pile: 4 zones along the bed
  const zones = [[-0.7, -0.32], [-0.32, 0.06], [0.06, 0.44], [0.44, 0.82]];
  const start = variant % FRUITS.length;
  zones.forEach(([z0, z1], zi) => {
    const f = FRUITS[(start + zi) % FRUITS.length];
    for (let layer = 0; layer < 3; layer++) {
      const inset = layer * 0.085 + f.r;
      const y = 0.82 + layer * 0.12;
      const step = f.r * 2;
      for (let x = -0.48 + inset; x <= 0.48 - inset + 1e-6; x += step) {
        for (let z = z0 + inset * 0.6; z <= z1 - inset * 0.6 + 1e-6; z += step) {
          const jx = (rnd() - 0.5) * 0.02;
          const jz = (rnd() - 0.5) * 0.02;
          if (f.kind === 'banana') {
            b.sphere(1, 6, 4, f.col, [x + jx, y, z + jz], [0.045, 0.045, 0.12], [0, rnd() * Math.PI, 0.3]);
          } else {
            b.ico(f.r * (0.9 + rnd() * 0.2), 0, f.col, [x + jx, y, z + jz]);
          }
        }
      }
    }
  });
  b.ico(0.09, 0, 0x3fa34d, [0, 1.2, 0.25], [1.2, 1, 1.4]);
  // price board
  b.tube([0.42, 0.8, 0.84], [0.42, 1.12, 0.84], 0.012, 4, dark);
  b.box(0.26, 0.15, 0.015, 0xffffff, [0.42, 1.18, 0.845]);
  b.box(0.18, 0.04, 0.02, 0xe02020, [0.42, 1.18, 0.846]);
  const cartGeo = markShared(b.build());

  // umbrella with colourful segments
  const ub = new GeoBuilder();
  ub.tube([0, 0.7, 0], [0, 2.12, 0], 0.02, 6, 0x555555);
  const cone = new THREE.ConeGeometry(0.85, 0.32, 8, 1, false).toNonIndexed();
  const pos = cone.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const palette = UMBRELLA_COLS[variant % UMBRELLA_COLS.length].map((c) => new THREE.Color(c));
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const a = (Math.atan2(cx, cz) + Math.PI * 2) % (Math.PI * 2);
    const c = palette[Math.floor(a / (Math.PI / 4)) % palette.length];
    for (let k = 0; k < 3; k++) {
      cols[(i + k) * 3] = c.r;
      cols[(i + k) * 3 + 1] = c.g;
      cols[(i + k) * 3 + 2] = c.b;
    }
  }
  cone.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  ub.add(cone, null, [0, 2.26, 0]);
  ub.sphere(0.035, 6, 4, 0xffffff, [0, 2.43, 0]);
  const umbrellaGeo = markShared(ub.build());

  const mat = getMaterial('flat');
  return () => {
    const g = new THREE.Group();
    const cart = new THREE.Mesh(cartGeo, mat);
    cart.castShadow = true;
    g.add(cart);
    const um = new THREE.Mesh(umbrellaGeo, mat);
    um.position.set(0, 0, -0.62);
    um.rotation.x = -0.08;
    um.castShadow = true;
    um.userData.ignoreBounds = true;
    g.add(um);
    return g;
  };
}
