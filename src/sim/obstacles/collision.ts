/**
 * 2D (XZ plane) collision helpers for the obstacle manager. Allocation free.
 * Boxes follow the world convention: a box with yaw `heading` has its local +Z (length)
 * along forward = (sin h, cos h) and its width across it.
 */

export interface Contact {
  /** True when the shapes overlap. */
  hit: boolean;
  /** Surface separation (m): > 0 gap, < 0 penetration. */
  distance: number;
  /** Unit normal (world XZ) pointing from the box toward the capsule. */
  nx: number;
  nz: number;
}

export const makeContact = (): Contact => ({ hit: false, distance: 0, nx: 0, nz: 1 });

/** Liang–Barsky: does segment a→b touch the axis-aligned box |x| <= hw, |z| <= hl? */
function segmentHitsAabb(ax: number, az: number, bx: number, bz: number, hw: number, hl: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dz = bz - az;
  if (Math.abs(dx) < 1e-9) {
    if (ax < -hw || ax > hw) return false;
  } else {
    let ta = (-hw - ax) / dx;
    let tb = (hw - ax) / dx;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  if (Math.abs(dz) < 1e-9) {
    if (az < -hl || az > hl) return false;
  } else {
    let ta = (-hl - az) / dz;
    let tb = (hl - az) / dz;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

/**
 * Capsule (segment a–b, radius r) vs oriented box (centre c, yaw, half width/length).
 * Fills `out` and returns `out.hit`. A circle is a capsule with a == b.
 */
export function capsuleVsObb(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  r: number,
  cx: number,
  cz: number,
  heading: number,
  halfW: number,
  halfL: number,
  out: Contact,
): boolean {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  // Local axes: u (across) and f (along).
  const ux = fz;
  const uz = -fx;
  const pax = ax - cx;
  const paz = az - cz;
  const pbx = bx - cx;
  const pbz = bz - cz;
  const lax = pax * ux + paz * uz;
  const laz = pax * fx + paz * fz;
  const lbx = pbx * ux + pbz * uz;
  const lbz = pbx * fx + pbz * fz;

  let lnx: number;
  let lnz: number;
  let dist: number;

  if (segmentHitsAabb(lax, laz, lbx, lbz, halfW, halfL)) {
    // Deep overlap: push out through the face closest to the capsule centre.
    const mx = (lax + lbx) * 0.5;
    const mz = (laz + lbz) * 0.5;
    const px = halfW - Math.abs(mx);
    const pz = halfL - Math.abs(mz);
    if (px < pz) {
      lnx = mx >= 0 ? 1 : -1;
      lnz = 0;
      dist = -(px + r);
    } else {
      lnx = 0;
      lnz = mz >= 0 ? 1 : -1;
      dist = -(pz + r);
    }
  } else {
    let best = Infinity;
    let sx = 0;
    let sz = 0;
    let qx = 0;
    let qz = 0;
    // Segment end points vs box.
    for (let i = 0; i < 2; i++) {
      const px = i === 0 ? lax : lbx;
      const pz = i === 0 ? laz : lbz;
      const cxq = px < -halfW ? -halfW : px > halfW ? halfW : px;
      const czq = pz < -halfL ? -halfL : pz > halfL ? halfL : pz;
      const d2 = (px - cxq) * (px - cxq) + (pz - czq) * (pz - czq);
      if (d2 < best) {
        best = d2;
        sx = px;
        sz = pz;
        qx = cxq;
        qz = czq;
      }
    }
    // Box corners vs segment.
    const dx = lbx - lax;
    const dz = lbz - laz;
    const len2 = dx * dx + dz * dz;
    for (const [kx, kz] of CORNERS) {
      const cx2 = kx * halfW;
      const cz2 = kz * halfL;
      let t = len2 > 1e-12 ? ((cx2 - lax) * dx + (cz2 - laz) * dz) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = lax + dx * t;
      const pz = laz + dz * t;
      const d2 = (px - cx2) * (px - cx2) + (pz - cz2) * (pz - cz2);
      if (d2 < best) {
        best = d2;
        sx = px;
        sz = pz;
        qx = cx2;
        qz = cz2;
      }
    }
    const d = Math.sqrt(best);
    if (d > 1e-6) {
      lnx = (sx - qx) / d;
      lnz = (sz - qz) / d;
    } else {
      lnx = 0;
      lnz = 1;
    }
    dist = d - r;
  }

  out.distance = dist;
  out.hit = dist < 0;
  out.nx = ux * lnx + fx * lnz;
  out.nz = uz * lnx + fz * lnz;
  return out.hit;
}
