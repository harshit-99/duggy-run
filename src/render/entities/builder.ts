import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type V3 = readonly [number, number, number];
export type ColorFn = (p: THREE.Vector3) => THREE.ColorRepresentation;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _v = new THREE.Vector3();

/** Geometries / materials / textures shared between many objects: never dispose them per instance. */
export const sharedResources = new WeakSet<object>();

export function markShared<T extends object>(o: T): T {
  sharedResources.add(o);
  return o;
}

export function composeMatrix(pos?: V3, rot?: V3, scale?: V3, out = new THREE.Matrix4()): THREE.Matrix4 {
  _p.set(pos ? pos[0] : 0, pos ? pos[1] : 0, pos ? pos[2] : 0);
  _e.set(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0);
  _q.setFromEuler(_e);
  _s.set(scale ? scale[0] : 1, scale ? scale[1] : 1, scale ? scale[2] : 1);
  return out.compose(_p, _q, _s);
}

/** Converts a primitive into a non-indexed position/normal/color geometry so everything can be merged. */
function prepare(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation | ColorFn | null, matrix: THREE.Matrix4): THREE.BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'color') g.deleteAttribute(name);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  const pos = g.attributes.position as THREE.BufferAttribute;
  if (color !== null || !g.attributes.color) {
    const arr = new Float32Array(pos.count * 3);
    if (typeof color === 'function') {
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i);
        _c.set(color(_v));
        arr[i * 3] = _c.r;
        arr[i * 3 + 1] = _c.g;
        arr[i * 3 + 2] = _c.b;
      }
    } else {
      _c.set(color ?? 0xffffff);
      for (let i = 0; i < pos.count; i++) {
        arr[i * 3] = _c.r;
        arr[i * 3 + 1] = _c.g;
        arr[i * 3 + 2] = _c.b;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}

/**
 * Collects coloured primitives (vertex colours) and merges them into a single geometry.
 * Rotations are Euler XYZ in radians. Avoid negative scales (they flip the winding).
 */
export class GeoBuilder {
  private parts: THREE.BufferGeometry[] = [];

  get isEmpty(): boolean {
    return this.parts.length === 0;
  }

  /** Adds (and consumes) `geo` with a colour (or per-vertex colour function, evaluated after transform). */
  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation | ColorFn | null, pos?: V3, rot?: V3, scale?: V3): this {
    this.parts.push(prepare(geo, color, composeMatrix(pos, rot, scale, _m)));
    return this;
  }

  addMatrix(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation | ColorFn | null, matrix: THREE.Matrix4): this {
    this.parts.push(prepare(geo, color, matrix));
    return this;
  }

  box(w: number, h: number, d: number, color: THREE.ColorRepresentation | ColorFn, pos?: V3, rot?: V3, scale?: V3): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, pos, rot, scale);
  }

  /** Cylinder along local Y. */
  cyl(rTop: number, rBottom: number, h: number, seg: number, color: THREE.ColorRepresentation | ColorFn, pos?: V3, rot?: V3, scale?: V3, open = false): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open), color, pos, rot, scale);
  }

  /** Cylinder between two points (radius r). */
  tube(a: V3, b: V3, r: number, seg: number, color: THREE.ColorRepresentation | ColorFn, rEnd = r): this {
    const va = new THREE.Vector3(a[0], a[1], a[2]);
    const vb = new THREE.Vector3(b[0], b[1], b[2]);
    const len = va.distanceTo(vb);
    if (len < 1e-5) return this;
    const geo = new THREE.CylinderGeometry(rEnd, r, len, seg, 1);
    const dir = vb.clone().sub(va).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const mid = va.add(vb).multiplyScalar(0.5);
    const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
    return this.addMatrix(geo, color, m);
  }

  sphere(r: number, ws: number, hs: number, color: THREE.ColorRepresentation | ColorFn, pos?: V3, scale?: V3, rot?: V3): this {
    return this.add(new THREE.SphereGeometry(r, ws, hs), color, pos, rot, scale);
  }

  /** Low-poly icosphere-ish blob. */
  ico(r: number, detail: number, color: THREE.ColorRepresentation | ColorFn, pos?: V3, scale?: V3, rot?: V3): this {
    return this.add(new THREE.IcosahedronGeometry(r, detail), color, pos, rot, scale);
  }

  cone(r: number, h: number, seg: number, color: THREE.ColorRepresentation | ColorFn, pos?: V3, rot?: V3, scale?: V3): this {
    return this.add(new THREE.ConeGeometry(r, h, seg), color, pos, rot, scale);
  }

  torus(R: number, r: number, rs: number, ts: number, color: THREE.ColorRepresentation | ColorFn, pos?: V3, rot?: V3, scale?: V3, arc = Math.PI * 2): this {
    return this.add(new THREE.TorusGeometry(R, r, rs, ts, arc), color, pos, rot, scale);
  }

  /** Extrudes a side profile drawn in the (z, y) plane across X (centred, total width `width`). */
  profileX(points: ReadonlyArray<readonly [number, number]>, width: number, color: THREE.ColorRepresentation | ColorFn, xOffset = 0, bevel = 0): this {
    const shape = new THREE.Shape();
    points.forEach(([z, y], i) => (i === 0 ? shape.moveTo(z, y) : shape.lineTo(z, y)));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: width - bevel * 2,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 1,
      curveSegments: 4,
    });
    // shape x -> world z, shape y -> world y, extrude z -> world -x
    geo.translate(0, 0, -(width - bevel * 2) / 2);
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0));
    m.setPosition(xOffset, 0, 0);
    return this.addMatrix(geo, color, m);
  }

  /** Flat irregular disc on the XZ plane facing up (fan), colour from centre to edge. */
  blob(radiusX: number, radiusZ: number, segs: number, jitter: number, seed: number, center: THREE.ColorRepresentation, edge: THREE.ColorRepresentation, y = 0, cx = 0, cz = 0): this {
    const rnd = seeded(seed);
    const radii: number[] = [];
    for (let i = 0; i < segs; i++) radii.push(1 - jitter + rnd() * jitter * 2);
    const pos: number[] = [];
    const col: number[] = [];
    const cc = new THREE.Color(center);
    const ce = new THREE.Color(edge);
    const pt = (i: number): [number, number] => {
      const a = ((i % segs) / segs) * Math.PI * 2;
      const r = (radii[i % segs] + radii[(i + 1) % segs] * 0.3 + radii[(i + segs - 1) % segs] * 0.3) / 1.6;
      return [Math.cos(a) * radiusX * r, Math.sin(a) * radiusZ * r];
    };
    for (let i = 0; i < segs; i++) {
      const [x1, z1] = pt(i);
      const [x2, z2] = pt(i + 1);
      // counter-clockwise seen from above (+Y normal)
      pos.push(0, y, 0, x2, y, z2, x1, y, z1);
      col.push(cc.r, cc.g, cc.b, ce.r, ce.g, ce.b, ce.r, ce.g, ce.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    return this.add(g, null, [cx, 0, cz]);
  }

  /** Merges everything added so far. The builder is emptied. */
  build(): THREE.BufferGeometry {
    if (this.parts.length === 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([], 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute([], 3));
      this.parts = [];
      return g;
    }
    const merged = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    if (!merged) throw new Error('GeoBuilder: merge failed');
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return merged;
  }
}

/** Small deterministic PRNG for model details. */
export function seeded(seed: number): () => number {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* Shared materials                                                    */
/* ------------------------------------------------------------------ */

export type MatKind = 'flat' | 'smooth' | 'gloss' | 'fur' | 'glow' | 'additive' | 'glass';

const materials = new Map<MatKind, THREE.Material>();

export function getMaterial(kind: MatKind): THREE.Material {
  let m = materials.get(kind);
  if (m) return m;
  switch (kind) {
    case 'flat':
      m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.78, metalness: 0.02 });
      break;
    case 'smooth':
      m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
      break;
    case 'gloss':
      m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.35, metalness: 0.15 });
      break;
    case 'fur':
      m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
      break;
    case 'glass':
      m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.4 });
      break;
    case 'glow':
      m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
      break;
    case 'additive':
      m = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      break;
  }
  m.name = `entities:${kind}`;
  markShared(m);
  materials.set(kind, m);
  return m;
}

/* ------------------------------------------------------------------ */
/* Canvas textures (lazy, browser only)                                */
/* ------------------------------------------------------------------ */

const textures = new Map<string, THREE.Texture | null>();

function makeCanvasTexture(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.Texture | null {
  if (textures.has(key)) return textures.get(key) ?? null;
  let tex: THREE.Texture | null = null;
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        draw(ctx);
        tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        markShared(tex);
      }
    } catch {
      tex = null;
    }
  }
  textures.set(key, tex);
  return tex;
}

const FONT = '"Arial Black", "Impact", "Helvetica Neue", Arial, sans-serif';

export function getWoofTexture(): THREE.Texture | null {
  return makeCanvasTexture('woof', 512, 320, (ctx) => {
    const w = 512;
    const h = 320;
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = 'round';
    // bubble body + tail: stroke both outlines first, then fill both so only the outer outline remains
    const cx = w / 2;
    const cy = 135;
    const ellipse = (): void => {
      ctx.beginPath();
      ctx.ellipse(cx, cy, 228, 118, 0, 0, Math.PI * 2);
    };
    const tail = (): void => {
      ctx.beginPath();
      ctx.moveTo(cx - 70, cy + 90);
      ctx.lineTo(cx - 125, h - 14);
      ctx.lineTo(cx - 10, cy + 100);
      ctx.closePath();
    };
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 14;
    ellipse();
    ctx.stroke();
    tail();
    ctx.stroke();
    ellipse();
    ctx.fill();
    tail();
    ctx.fill();
    // text
    ctx.font = `900 104px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 18;
    ctx.strokeStyle = '#111111';
    ctx.strokeText('WOOF!', cx, cy + 6);
    const grad = ctx.createLinearGradient(0, cy - 50, 0, cy + 50);
    grad.addColorStop(0, '#ffdd33');
    grad.addColorStop(1, '#ff5a1f');
    ctx.fillStyle = grad;
    ctx.fillText('WOOF!', cx, cy + 6);
  });
}

export function getHeartTexture(): THREE.Texture | null {
  return makeCanvasTexture('heart', 128, 128, (ctx) => {
    ctx.clearRect(0, 0, 128, 128);
    ctx.beginPath();
    ctx.moveTo(64, 112);
    ctx.bezierCurveTo(10, 72, 4, 40, 24, 22);
    ctx.bezierCurveTo(42, 6, 60, 16, 64, 34);
    ctx.bezierCurveTo(68, 16, 86, 6, 104, 22);
    ctx.bezierCurveTo(124, 40, 118, 72, 64, 112);
    ctx.closePath();
    ctx.fillStyle = '#ff3b6b';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(40, 38, 10, 6, -0.7, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fill();
  });
}

export function getStarTexture(): THREE.Texture | null {
  return makeCanvasTexture('star', 128, 128, (ctx) => {
    ctx.clearRect(0, 0, 128, 128);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 58 : 24;
      const x = 64 + Math.cos(a) * r;
      const y = 66 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#ffe14d';
    ctx.strokeStyle = '#a05a00';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.fill();
  });
}

/** Removes `obj` from its parent and disposes geometries/materials that are not shared caches. */
export function disposeObject(obj: THREE.Object3D): void {
  obj.removeFromParent();
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry && !sharedResources.has(mesh.geometry)) mesh.geometry.dispose();
    const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
    if (mat) {
      for (const m of Array.isArray(mat) ? mat : [mat]) {
        if (!sharedResources.has(m)) m.dispose();
      }
    }
  });
}

/** Creates a mesh with shadow flags. */
export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, cast = false, receive = false): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}
