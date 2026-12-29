import type { HudData } from '../core/contracts';
import { h } from './dom';

/** World radius (m) shown from the centre of the minimap to its rim. */
const RADIUS_M = 120;
const GRID_M = 40;

const COL_GRID = 'rgba(255,255,255,0.22)';
const COL_OUTLINE = '#2b3440';
const COL_ROAD = '#7b8794';
const COL_STUB = '#5d6772';
const COL_GPS = '#ffb703';
const COL_DOG = '#ff5a1f';
const COL_DARK = '#023047';

/**
 * Heading-up circular minimap drawn on a 2D canvas.
 * World → screen uses one affine transform so polylines are drawn in metres.
 */
export class Minimap {
  readonly el: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private size = 0;
  private dpr = 1;
  private ro: ResizeObserver | null = null;

  constructor() {
    this.el = h('div', 'dr-minimap');
    this.canvas = h('canvas');
    this.el.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.measure());
      this.ro.observe(this.canvas);
    }
  }

  measure(): void {
    const css = this.canvas.clientWidth;
    if (!css) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.max(16, Math.round(css * dpr));
    if (px !== this.size || dpr !== this.dpr) {
      this.size = px;
      this.dpr = dpr;
      this.canvas.width = px;
      this.canvas.height = px;
    }
  }

  draw(m: HudData['minimap'], timeMs: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.size) {
      this.measure();
      if (!this.size) return;
    }
    const S = this.size;
    const c = S / 2;
    const scale = c / RADIUS_M;
    const px = m.playerX;
    const pz = m.playerZ;
    const sn = Math.sin(m.playerHeading);
    const cs = Math.cos(m.playerHeading);
    // screen = c + scale * (local right, -local forward)
    //   local right   = -dx·cosθ + dz·sinθ
    //   local forward =  dx·sinθ + dz·cosθ
    const a = -scale * cs;
    const b = -scale * sn;
    const cc = scale * sn;
    const d = -scale * cs;
    const e = c - a * px - cc * pz;
    const f = c - b * px - d * pz;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, S, S);

    ctx.setTransform(a, b, cc, d, e, f);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // City-block grid (moves/rotates with the world).
    const reach = RADIUS_M * 1.45;
    ctx.strokeStyle = COL_GRID;
    ctx.lineWidth = 1.2 * this.dpr / scale;
    ctx.beginPath();
    const gx0 = Math.floor((px - reach) / GRID_M) * GRID_M;
    const gz0 = Math.floor((pz - reach) / GRID_M) * GRID_M;
    for (let x = gx0; x <= px + reach; x += GRID_M) {
      ctx.moveTo(x, pz - reach);
      ctx.lineTo(x, pz + reach);
    }
    for (let z = gz0; z <= pz + reach; z += GRID_M) {
      ctx.moveTo(px - reach, z);
      ctx.lineTo(px + reach, z);
    }
    ctx.stroke();

    const polys = m.polylines;
    const outlineW = (2.2 * this.dpr) / scale;
    const minRoad = (5 * this.dpr) / scale;
    const cull = RADIUS_M * 1.6;

    // Pass 1: dark outlines.
    ctx.strokeStyle = COL_OUTLINE;
    ctx.fillStyle = COL_OUTLINE;
    for (let i = 0; i < polys.length; i++) {
      const p = polys[i];
      if (!this.near(p.points, px, pz, cull)) continue;
      const w = Math.max(minRoad, p.halfWidth * 2);
      if (p.kind === 'junction') {
        this.trace(ctx, p.points, true);
        ctx.lineWidth = outlineW * 2;
        ctx.fill();
        ctx.stroke();
      } else {
        this.trace(ctx, p.points, false);
        ctx.lineWidth = w + outlineW * 2;
        ctx.stroke();
      }
    }
    // Pass 2: road surface (stubs first so route/junction pieces sit on top).
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < polys.length; i++) {
        const p = polys[i];
        const isStub = p.kind === 'stub';
        if ((pass === 0) !== isStub) continue;
        if (!this.near(p.points, px, pz, cull)) continue;
        if (p.kind === 'junction') {
          this.trace(ctx, p.points, true);
          ctx.fillStyle = COL_ROAD;
          ctx.fill();
        } else {
          this.trace(ctx, p.points, false);
          ctx.strokeStyle = isStub ? COL_STUB : COL_ROAD;
          ctx.lineWidth = Math.max(minRoad, p.halfWidth * 2);
          ctx.stroke();
        }
      }
    }
    // Pass 3: GPS line along the dog's route.
    ctx.strokeStyle = COL_GPS;
    for (let i = 0; i < polys.length; i++) {
      const p = polys[i];
      if (p.kind !== 'route' || !this.near(p.points, px, pz, cull)) continue;
      this.trace(ctx, p.points, false);
      ctx.lineWidth = Math.max((2.2 * this.dpr) / scale, p.halfWidth * 0.45);
      ctx.stroke();
    }

    // ---- screen-space overlays
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dpr = this.dpr;
    const unit = S / 180; // design unit relative to a 180 px map

    // Dog
    const ddx = m.dogX - px;
    const ddz = m.dogZ - pz;
    const lr = -ddx * cs + ddz * sn;
    const lf = ddx * sn + ddz * cs;
    const sx = c + lr * scale;
    const sy = c - lf * scale;
    const distPx = Math.hypot(sx - c, sy - c);
    const rim = c - 13 * unit;
    const pulse = (timeMs % 900) / 900;
    if (distPx > rim) {
      const ang = Math.atan2(sy - c, sx - c);
      const ax = c + Math.cos(ang) * rim;
      const ay = c + Math.sin(ang) * rim;
      const sc = unit * (1 + 0.12 * Math.sin(pulse * Math.PI * 2));
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      ctx.scale(sc, sc);
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7, -9);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-7, 9);
      ctx.closePath();
      ctx.fillStyle = COL_DOG;
      ctx.strokeStyle = COL_DARK;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      const r = 8.5 * unit;
      // expanding halo
      ctx.beginPath();
      ctx.arc(sx, sy, r * (1 + pulse * 1.1), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,90,31,${(0.55 * (1 - pulse)).toFixed(3)})`;
      ctx.fill();
      const rr = r * (1 + 0.1 * Math.sin(pulse * Math.PI * 2));
      ctx.beginPath();
      ctx.arc(sx, sy, rr, 0, Math.PI * 2);
      ctx.fillStyle = COL_DOG;
      ctx.fill();
      ctx.lineWidth = 2 * unit;
      ctx.strokeStyle = COL_DARK;
      ctx.stroke();
      this.paw(ctx, sx, sy + 0.4 * unit, rr * 0.72);
    }

    // Player arrow (always heading up).
    const k = 1.05 * unit;
    ctx.beginPath();
    ctx.moveTo(c, c - 10 * k);
    ctx.lineTo(c + 7.5 * k, c + 8 * k);
    ctx.lineTo(c, c + 4 * k);
    ctx.lineTo(c - 7.5 * k, c + 8 * k);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = COL_DARK;
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.5 * dpr, 2.4 * unit);
    ctx.stroke();
    ctx.fill();
  }

  private trace(ctx: CanvasRenderingContext2D, pts: HudData['minimap']['polylines'][number]['points'], close: boolean): void {
    ctx.beginPath();
    if (pts.length === 0) return;
    ctx.moveTo(pts[0].x, pts[0].z);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].z);
    if (close) ctx.closePath();
  }

  /** Cheap visibility test: any vertex (or the segment span) inside the cull box. */
  private near(pts: HudData['minimap']['polylines'][number]['points'], px: number, pz: number, r: number): boolean {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    return maxX >= px - r && minX <= px + r && maxZ >= pz - r && minZ <= pz + r;
  }

  private paw(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(x, y + s * 0.3, s * 0.42, s * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    const toes: [number, number][] = [
      [-0.55, -0.12],
      [-0.2, -0.52],
      [0.2, -0.52],
      [0.55, -0.12],
    ];
    for (const [tx, ty] of toes) {
      ctx.beginPath();
      ctx.arc(x + tx * s, y + ty * s, s * 0.17, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  dispose(): void {
    this.ro?.disconnect();
    this.ro = null;
  }
}
