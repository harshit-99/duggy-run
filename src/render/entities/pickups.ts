import * as THREE from 'three';
import { GeoBuilder, markShared } from './builder';

let coinGeo: THREE.BufferGeometry | null = null;
let nitroGeo: THREE.BufferGeometry | null = null;
let coinMat: THREE.Material | null = null;
let nitroMat: THREE.Material | null = null;

/** Extra bob amplitude added by userData.update (the ObstacleManager also bobs the root). */
const BOB = 0.05;

function pawPrint(b: GeoBuilder, z: number, col: number): void {
  const rx = Math.PI / 2;
  b.cyl(0.1, 0.1, 0.02, 10, col, [0, -0.06, z], [rx, 0, 0], [1.15, 1, 0.9]);
  for (const [x, y] of [[-0.125, 0.06], [-0.045, 0.125], [0.045, 0.125], [0.125, 0.06]] as const) {
    b.cyl(0.042, 0.042, 0.02, 7, col, [x, y, z], [rx, 0, 0], [1, 1, 1.2]);
  }
}

function getCoin(): { geo: THREE.BufferGeometry; mat: THREE.Material } {
  if (!coinGeo) {
    const b = new GeoBuilder();
    const rx = Math.PI / 2;
    b.cyl(0.33, 0.33, 0.07, 22, 0xffc928, [0, 0, 0], [rx, 0, 0]);
    b.torus(0.32, 0.035, 4, 22, 0xf0a400, [0, 0, 0]);
    pawPrint(b, 0.04, 0xe08a00);
    pawPrint(b, -0.04, 0xe08a00);
    coinGeo = markShared(b.build());
    coinMat = markShared(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        metalness: 0.45,
        roughness: 0.3,
        emissive: 0xffa200,
        emissiveIntensity: 0.28,
      }),
    );
  }
  return { geo: coinGeo, mat: coinMat! };
}

function getNitro(): { geo: THREE.BufferGeometry; mat: THREE.Material } {
  if (!nitroGeo) {
    const b = new GeoBuilder();
    b.cyl(0.17, 0.17, 0.5, 14, 0x1f6bff, [0, 0, 0]);
    b.cyl(0.18, 0.18, 0.06, 14, 0xd5dae0, [0, 0.27, 0]);
    b.cyl(0.18, 0.18, 0.06, 14, 0xd5dae0, [0, -0.27, 0]);
    b.cyl(0.06, 0.08, 0.08, 10, 0xd5dae0, [0, 0.33, 0]);
    b.cyl(0.035, 0.035, 0.06, 8, 0xff3030, [0, 0.39, 0]);
    b.cyl(0.175, 0.175, 0.05, 14, 0xffffff, [0, -0.17, 0]);
    const bolt = new THREE.Shape();
    const pts: [number, number][] = [[-0.03, 0.17], [0.09, 0.17], [0.02, 0.04], [0.1, 0.04], [-0.07, -0.17], [-0.01, -0.02], [-0.09, -0.02]];
    pts.forEach(([x, y], i) => (i === 0 ? bolt.moveTo(x, y) : bolt.lineTo(x, y)));
    bolt.closePath();
    for (const side of [1, -1]) {
      const g = new THREE.ExtrudeGeometry(bolt, { depth: 0.03, bevelEnabled: false });
      b.add(g, 0xffe21a, [0, 0.03, side * 0.15], [0, side > 0 ? 0 : Math.PI, 0]);
    }
    nitroGeo = markShared(b.build());
    nitroMat = markShared(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        metalness: 0.3,
        roughness: 0.3,
        emissive: 0x1a4dff,
        emissiveIntensity: 0.3,
      }),
    );
  }
  return { geo: nitroGeo, mat: nitroMat! };
}

/**
 * Floating pickup, visual CENTRED on the origin (place the root at the pickup's centre height,
 * e.g. ~1 m). Faces ±Z (coin disc normal = Z). `userData.update(dt)` spins it around Y and bobs it
 * slightly (inner mesh only, so it composes with any root spin/bob done by the caller).
 */
export function createPickupModel(kind: 'coin' | 'nitro'): THREE.Object3D {
  const { geo, mat } = kind === 'coin' ? getCoin() : getNitro();
  const root = new THREE.Group();
  root.name = kind;
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = kind === 'nitro';
  root.add(m);
  let t = Math.random() * 10;
  const spin = kind === 'coin' ? 1.6 : 1.2;
  root.userData.kind = kind;
  root.userData.update = (dt: number) => {
    t += dt;
    m.rotation.y += dt * spin;
    m.position.y = Math.sin(t * 2.2) * BOB;
    if (kind === 'nitro') m.rotation.z = Math.sin(t * 2) * 0.15;
  };
  return root;
}
