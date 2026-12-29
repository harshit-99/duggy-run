import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _nm = new THREE.Matrix3();
const _c = new THREE.Color();

/** UV rectangle [u0, v0, u1, v1]. */
export type UvRect = readonly [number, number, number, number];

// Box faces: normal N, in-plane axes U, V with U × V = N (CCW from outside).
const FACES: ReadonlyArray<readonly [number[], number[], number[]]> = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

export type ColorLike = number | THREE.Color;

/**
 * Accumulates flat-shaded, vertex-coloured (optionally UV-mapped) geometry in world space so a
 * whole road piece / block of scenery becomes a single draw call. Primitives are given in a
 * local "frame" (position + yaw), set with `frame()`.
 */
export class GeoBuilder {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly uv: number[] | null;
  private readonly idx: number[] = [];
  private readonly frameM = new THREE.Matrix4();
  private frameYaw = 0;

  constructor(withUv = false) {
    this.uv = withUv ? [] : null;
  }

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  get empty(): boolean {
    return this.idx.length === 0;
  }

  /** Set the local frame: origin (x, y, z) and yaw `rotY` (local +Z → (sin, 0, cos)). */
  frame(x: number, y: number, z: number, rotY: number): this {
    this.frameM.makeRotationY(rotY).setPosition(x, y, z);
    this.frameYaw = rotY;
    return this;
  }

  resetFrame(): this {
    this.frameM.identity();
    this.frameYaw = 0;
    return this;
  }

  /** Transform a local point to world space using the current frame. */
  toWorld(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(x, y, z).applyMatrix4(this.frameM);
  }

  get yaw(): number {
    return this.frameYaw;
  }

  private color(c: ColorLike): THREE.Color {
    return typeof c === 'number' ? _c.setHex(c) : _c.copy(c);
  }

  /** Raw world-space vertex. Returns its index. */
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE.Color, u = 0, v = 0): number {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.col.push(c.r, c.g, c.b);
    if (this.uv) this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /** World-space quad a→b→c→d (CCW seen from the front) with a flat normal. */
  quadWorld(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    color: ColorLike,
    uv?: UvRect,
  ): void {
    _a.set(bx - ax, by - ay, bz - az);
    _b.set(dx - ax, dy - ay, dz - az);
    _n.crossVectors(_a, _b).normalize();
    const c = this.color(color);
    const [u0, v0, u1, v1] = uv ?? [0, 0, 1, 1];
    const i = this.vertex(ax, ay, az, _n.x, _n.y, _n.z, c, u0, v0);
    this.vertex(bx, by, bz, _n.x, _n.y, _n.z, c, u1, v0);
    this.vertex(cx, cy, cz, _n.x, _n.y, _n.z, c, u1, v1);
    this.vertex(dx, dy, dz, _n.x, _n.y, _n.z, c, u0, v1);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** Upward-facing horizontal quad on height y from 4 XZ corners in perimeter order (either winding). */
  flat(
    ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number,
    y: number, color: ColorLike, uv?: UvRect,
  ): void {
    const up = (bz - az) * (dx - ax) - (bx - ax) * (dz - az) > 0;
    if (up) this.quadWorld(ax, y, az, bx, y, bz, cx, y, cz, dx, y, dz, color, uv);
    else {
      const r: UvRect | undefined = uv ? [uv[2], uv[1], uv[0], uv[3]] : undefined;
      this.quadWorld(bx, y, bz, ax, y, az, dx, y, dz, cx, y, cz, color, r);
    }
  }

  private emitBox(m: THREE.Matrix4, sx: number, sy: number, sz: number, color: ColorLike, uv?: UvRect, skipBottom = false) {
    const c = this.color(color);
    _nm.getNormalMatrix(m);
    const [u0, v0, u1, v1] = uv ?? [0, 0, 1, 1];
    for (let f = 0; f < 6; f++) {
      if (skipBottom && f === 3) continue;
      const [N, U, V] = FACES[f];
      _n.set(N[0], N[1], N[2]).applyMatrix3(_nm).normalize();
      const base = this.pos.length / 3;
      for (let k = 0; k < 4; k++) {
        const [cu, cv] = CORNERS[k];
        _p.set(
          ((N[0] + cu * U[0] + cv * V[0]) * sx) / 2,
          ((N[1] + cu * U[1] + cv * V[1]) * sy) / 2,
          ((N[2] + cu * U[2] + cv * V[2]) * sz) / 2,
        ).applyMatrix4(m);
        this.vertex(_p.x, _p.y, _p.z, _n.x, _n.y, _n.z, c, cu < 0 ? u0 : u1, cv < 0 ? v0 : v1);
      }
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  /** Box centred at local (cx, cy, cz) with size (sx, sy, sz) and optional local rotation (YXZ). */
  box(
    cx: number, cy: number, cz: number, sx: number, sy: number, sz: number,
    color: ColorLike, rx = 0, ry = 0, rz = 0, uv?: UvRect, skipBottom = false,
  ): void {
    _e.set(rx, ry, rz);
    _local.compose(_p.set(cx, cy, cz), _q.setFromEuler(_e), _s.set(1, 1, 1));
    _m.multiplyMatrices(this.frameM, _local);
    this.emitBox(_m, sx, sy, sz, color, uv, skipBottom);
  }

  /** Box resting on local y (bottom at `y`), skipping the hidden bottom face. */
  block(cx: number, y: number, cz: number, sx: number, sy: number, sz: number, color: ColorLike, ry = 0): void {
    this.box(cx, y + sy / 2, cz, sx, sy, sz, color, 0, ry, 0, undefined, true);
  }

  /** Thin beam between two WORLD points (ignores the frame). */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, thick: number, color: ColorLike): void {
    _a.set(bx - ax, by - ay, bz - az);
    const len = _a.length();
    if (len < 1e-4) return;
    _q.setFromUnitVectors(_z, _a.divideScalar(len));
    _m.compose(_p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _q, _s.set(1, 1, 1));
    this.emitBox(_m, thick, thick, len, color);
  }

  /** Sagging wire between two world points, as `segments` beams. */
  wire(ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number, thick: number, color: ColorLike, segments = 6): void {
    let px = ax;
    let py = ay;
    let pz = az;
    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      const y = ay + (by - ay) * t - sag * 4 * t * (1 - t);
      this.beam(px, py, pz, x, y, z, thick, color);
      px = x;
      py = y;
      pz = z;
    }
  }

  /** Vertical quad in the local XY plane at local z, facing local −Z (towards the road). */
  panel(cx: number, cy: number, cz: number, sx: number, sy: number, color: ColorLike, uv?: UvRect, ry = 0): void {
    _e.set(0, ry, 0);
    _local.compose(_p.set(cx, cy, cz), _q.setFromEuler(_e), _s.set(1, 1, 1));
    _m.multiplyMatrices(this.frameM, _local);
    const pts: THREE.Vector3[] = [];
    // Viewed from −Z the viewer's right is local −X.
    for (const [u, v] of CORNERS) pts.push(new THREE.Vector3((-u * sx) / 2, (v * sy) / 2, 0).applyMatrix4(_m));
    this.quadWorld(
      pts[0].x, pts[0].y, pts[0].z, pts[1].x, pts[1].y, pts[1].z,
      pts[2].x, pts[2].y, pts[2].z, pts[3].x, pts[3].y, pts[3].z,
      color, uv,
    );
  }

  /** Upright prism (low-poly cylinder / cone) with base at local (cx, y, cz). */
  cylinder(cx: number, y: number, cz: number, rBottom: number, rTop: number, h: number, seg: number, color: ColorLike, cap = true): void {
    const c = this.color(color).clone();
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const s = Math.sin(a);
      const k = Math.cos(a);
      pts.push(this.toWorld(cx + s * rBottom, y, cz + k * rBottom), this.toWorld(cx + s * rTop, y + h, cz + k * rTop));
    }
    for (let i = 0; i < seg; i++) {
      const b0 = pts[i * 2];
      const t0 = pts[i * 2 + 1];
      const b1 = pts[i * 2 + 2];
      const t1 = pts[i * 2 + 3];
      if (rTop > 1e-4) this.quadWorld(b0.x, b0.y, b0.z, b1.x, b1.y, b1.z, t1.x, t1.y, t1.z, t0.x, t0.y, t0.z, c);
      else {
        _a.set(b1.x - b0.x, b1.y - b0.y, b1.z - b0.z);
        _b.set(t0.x - b0.x, t0.y - b0.y, t0.z - b0.z);
        _n.crossVectors(_a, _b).normalize();
        const v = this.vertex(b0.x, b0.y, b0.z, _n.x, _n.y, _n.z, c);
        this.vertex(b1.x, b1.y, b1.z, _n.x, _n.y, _n.z, c);
        this.vertex(t0.x, t0.y, t0.z, _n.x, _n.y, _n.z, c);
        this.idx.push(v, v + 1, v + 2);
      }
    }
    if (cap && rTop > 1e-4) {
      const top = this.toWorld(cx, y + h, cz);
      const centre = this.vertex(top.x, top.y, top.z, 0, 1, 0, c);
      const first = this.pos.length / 3;
      for (let i = 0; i <= seg; i++) {
        const t = pts[i * 2 + 1];
        this.vertex(t.x, t.y, t.z, 0, 1, 0, c);
      }
      for (let i = 0; i < seg; i++) this.idx.push(centre, first + i, first + i + 1);
    }
  }

  /** Append an arbitrary geometry transformed by the frame × `local`. Uses its colours or `color`. */
  geometry(geo: THREE.BufferGeometry, local: THREE.Matrix4, color?: ColorLike): void {
    _m.multiplyMatrices(this.frameM, local);
    _nm.getNormalMatrix(_m);
    const p = geo.getAttribute('position');
    const n = geo.getAttribute('normal');
    const col = geo.getAttribute('color');
    const fixed = color !== undefined ? this.color(color).clone() : null;
    const base = this.pos.length / 3;
    const cc = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      _p.fromBufferAttribute(p, i).applyMatrix4(_m);
      _n.fromBufferAttribute(n, i).applyMatrix3(_nm).normalize();
      if (fixed) cc.copy(fixed);
      else if (col) cc.setRGB(col.getX(i), col.getY(i), col.getZ(i));
      else cc.setRGB(1, 1, 1);
      this.vertex(_p.x, _p.y, _p.z, _n.x, _n.y, _n.z, cc);
    }
    const index = geo.getIndex();
    if (index) for (let i = 0; i < index.count; i++) this.idx.push(base + index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
