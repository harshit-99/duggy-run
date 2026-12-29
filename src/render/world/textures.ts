import * as THREE from 'three';
import { Rng } from '../../core/rng';
import type { UvRect } from './GeoBuilder';

/** Road texture period along the road (m) and width across (m). */
export const ROAD_TEX_LENGTH = 12;
export const PLAIN_TEX_SIZE = 8;
export const GROUND_TEX_SIZE = 16;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finish(c: HTMLCanvasElement, repeat: boolean, anisotropy: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

function hex(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}

/** Speckle noise on top of a base colour; tiles because speckles wrap around. */
function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, rng: Rng, count: number, size: number, colors: string[], alpha: number) {
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[i % colors.length];
    const x = rng.next() * w;
    const y = rng.next() * h;
    const s = size * (0.4 + rng.next());
    for (const [ox, oy] of [[0, 0], [-w, 0], [0, -h], [-w, -h]]) {
      if (x + ox + s < 0 || y + oy + s < 0) continue;
      ctx.fillRect(x + ox, y + oy, s, s);
    }
  }
  ctx.globalAlpha = 1;
}

function asphaltBase(ctx: CanvasRenderingContext2D, w: number, h: number, base: number, rng: Rng) {
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, rng, (w * h) / 40, 2, ['#2c2e33', '#6d7077', '#50535a', '#7b7e85'], 0.35);
  // soft blotches
  for (let i = 0; i < 18; i++) {
    const x = rng.next() * w;
    const y = rng.next() * h;
    const r = 20 + rng.next() * 60;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rng.chance(0.5);
    g.addColorStop(0, dark ? 'rgba(20,20,25,0.18)' : 'rgba(140,140,150,0.10)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/**
 * Marked carriageway: u spans the full road width (left edge → right edge), v spans
 * ROAD_TEX_LENGTH metres. White edge lines, dashed lane lines, yellow double centre line.
 */
export function makeRoadTexture(halfWidth: number, base: number, anisotropy: number): THREE.CanvasTexture {
  const W = 512;
  const H = 1024;
  const [c, ctx] = canvas(W, H);
  const rng = new Rng(1234);
  asphaltBase(ctx, W, H, base, rng);
  const pxPerM = W / (halfWidth * 2);
  const pyPerM = H / ROAD_TEX_LENGTH;
  const X = (lat: number) => (lat + halfWidth) * pxPerM;
  // Tyre wear along lane centres.
  for (const lane of [-5.25, -1.75, 1.75, 5.25]) {
    for (const o of [-0.7, 0.7]) {
      ctx.fillStyle = 'rgba(25,25,30,0.07)';
      ctx.fillRect(X(lane + o) - 0.25 * pxPerM, 0, 0.5 * pxPerM, H);
    }
  }
  const line = (lat: number, width: number, color: string, from = 0, to = ROAD_TEX_LENGTH) => {
    ctx.fillStyle = color;
    ctx.fillRect(X(lat) - (width * pxPerM) / 2, from * pyPerM, width * pxPerM, (to - from) * pyPerM);
  };
  line(-halfWidth + 0.35, 0.15, '#eeeeee');
  line(halfWidth - 0.35, 0.15, '#eeeeee');
  line(-0.16, 0.11, '#f2c21b');
  line(0.16, 0.11, '#f2c21b');
  for (const lat of [-3.5, 3.5]) {
    line(lat, 0.12, '#e8e8e8', 1, 4);
    line(lat, 0.12, '#e8e8e8', 7, 10);
  }
  // Worn paint speckles over the lines.
  speckle(ctx, W, H, rng, 900, 2, ['#3a3c41'], 0.5);
  return finish(c, true, anisotropy);
}

export function makePlainAsphaltTexture(base: number, anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 256);
  asphaltBase(ctx, 256, 256, base, new Rng(99));
  return finish(c, true, anisotropy);
}

export interface GroundStyle {
  base: number;
  light: number;
  dark: number;
  dirt: number;
}

export function makeGroundTexture(s: GroundStyle, anisotropy: number): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const rng = new Rng(4242);
  ctx.fillStyle = hex(s.base);
  ctx.fillRect(0, 0, S, S);
  const blob = (color: number, alpha: number, rMin: number, rMax: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const x = rng.next() * S;
      const y = rng.next() * S;
      const r = rMin + rng.next() * (rMax - rMin);
      for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        const col = new THREE.Color(color);
        g.addColorStop(0, `rgba(${(col.r * 255) | 0},${(col.g * 255) | 0},${(col.b * 255) | 0},${alpha})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  };
  blob(s.dirt, 0.35, 30, 70, 4);
  blob(s.light, 0.3, 20, 50, 10);
  blob(s.dark, 0.18, 14, 34, 10);
  speckle(ctx, S, S, rng, 3200, 1.4, [hex(s.dark), hex(s.light)], 0.3);
  return finish(c, true, anisotropy);
}

/** Soft radial glow (lamp light pools, additive). */
export function makeGlowTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = canvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------------ */
/* Sign atlas                                                           */
/* ------------------------------------------------------------------ */

export const SHOP_SIGNS = [
  'SHARMA SWEETS', 'CHAI', 'MOBILE REPAIR', 'DUGGY DHABA', 'GUPTA STORE', 'FRESH FRUITS',
  'KIRANA STORE', 'TAILOR', 'CYCLE REPAIR', 'PHOTO STUDIO', 'JUICE CORNER', 'BOOK DEPOT',
  'HAIR SALON', 'LASSI', 'SAMOSA', 'CHAAT CORNER', 'DAIRY', 'BANGLES',
  'TOY SHOP', 'ELECTRICALS', 'KULFI', 'PANI PURI', 'BAKERY', 'OPTICALS',
] as const;
export const BILLBOARDS = ['DUGGY COLA', 'WEAR A HELMET!', 'SUPER ZIPPY', 'CHAI TIME', 'GO GREEN', 'RIDE SAFE'] as const;
export const NEON_SIGNS = ['OPEN 24x7', 'CAFE', 'MOMOS', 'PIZZA', 'HOTEL', 'GAMES'] as const;

type SpecialCell = 'ROAD CLOSED' | 'STRIPES' | 'PETROL' | 'WHITE' | 'MILESTONE';

const SIGN_COLORS: ReadonlyArray<readonly [string, string]> = [
  ['#d62828', '#fff3b0'], ['#f77f00', '#ffffff'], ['#1d3557', '#ffd166'], ['#2a9d8f', '#ffffff'],
  ['#ffd166', '#7b2cbf'], ['#06d6a0', '#073b4c'], ['#ef476f', '#ffffff'], ['#118ab2', '#ffffff'],
  ['#fefae0', '#bc4749'], ['#8338ec', '#ffffff'], ['#ffbe0b', '#3a0ca3'], ['#3a86ff', '#ffffff'],
];

const COLS = 4;
const ROWS = 16;

export class SignAtlas {
  readonly texture: THREE.CanvasTexture;
  private readonly cells = new Map<string, UvRect>();

  constructor(anisotropy: number) {
    const W = 1024;
    const H = 1024;
    const cw = W / COLS;
    const ch = H / ROWS;
    const [c, ctx] = canvas(W, H);
    let i = 0;
    const next = (name: string, draw: (x: number, y: number) => void) => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      i++;
      const x = col * cw;
      const y = row * ch;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cw, ch);
      ctx.clip();
      draw(x, y);
      ctx.restore();
      const inset = 2;
      this.cells.set(name, [(x + inset) / W, 1 - (y + ch - inset) / H, (x + cw - inset) / W, 1 - (y + inset) / H]);
    };
    const text = (x: number, y: number, label: string, color: string, size = 34, glow?: string) => {
      ctx.font = `900 ${size}px "Trebuchet MS", "Arial Black", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = ctx.measureText(label).width;
      const scale = Math.min(1, (cw - 26) / w);
      ctx.save();
      ctx.translate(x + cw / 2, y + ch / 2 + 2);
      ctx.scale(scale, 1);
      if (glow) {
        ctx.shadowColor = glow;
        ctx.shadowBlur = 14;
      }
      ctx.fillStyle = color;
      ctx.fillText(label, 0, 0);
      ctx.restore();
    };
    const board = (x: number, y: number, bg: string, border: string) => {
      ctx.fillStyle = border;
      ctx.fillRect(x, y, cw, ch);
      ctx.fillStyle = bg;
      ctx.fillRect(x + 5, y + 5, cw - 10, ch - 10);
    };

    SHOP_SIGNS.forEach((label, k) => {
      const [bg, fg] = SIGN_COLORS[k % SIGN_COLORS.length];
      next(label, (x, y) => {
        board(x, y, bg, fg);
        text(x, y, label, fg);
      });
    });
    BILLBOARDS.forEach((label, k) => {
      const [bg, fg] = SIGN_COLORS[(k * 5 + 3) % SIGN_COLORS.length];
      next(label, (x, y) => {
        const g = ctx.createLinearGradient(x, y, x + cw, y + ch);
        g.addColorStop(0, bg);
        g.addColorStop(1, '#ffffff');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, cw, ch);
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(x + 30, y + ch / 2, 20, 0, Math.PI * 2);
        ctx.fill();
        text(x + 18, y, label, '#1b1b1b', 32);
      });
    });
    const neon = ['#ff4fd8', '#3df2ff', '#ffe066', '#7bff6b', '#ff7a3d', '#b98cff'];
    NEON_SIGNS.forEach((label, k) => {
      next(label, (x, y) => {
        ctx.fillStyle = '#0d0b1e';
        ctx.fillRect(x, y, cw, ch);
        ctx.strokeStyle = neon[(k + 2) % neon.length];
        ctx.lineWidth = 4;
        ctx.shadowColor = ctx.strokeStyle;
        ctx.shadowBlur = 10;
        ctx.strokeRect(x + 6, y + 6, cw - 12, ch - 12);
        ctx.shadowBlur = 0;
        text(x, y, label, '#ffffff', 34, neon[k % neon.length]);
      });
    });
    const special: Record<SpecialCell, (x: number, y: number) => void> = {
      'ROAD CLOSED': (x, y) => {
        board(x, y, '#d62828', '#ffffff');
        text(x, y, 'ROAD CLOSED', '#ffffff', 36);
      },
      STRIPES: (x, y) => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, cw, ch);
        ctx.fillStyle = '#e02020';
        for (let s = -ch; s < cw + ch; s += 48) {
          ctx.beginPath();
          ctx.moveTo(x + s, y + ch);
          ctx.lineTo(x + s + 24, y + ch);
          ctx.lineTo(x + s + 24 + ch, y);
          ctx.lineTo(x + s + ch, y);
          ctx.fill();
        }
      },
      PETROL: (x, y) => {
        board(x, y, '#0b6e4f', '#ffd60a');
        text(x, y, 'PETROL • DIESEL', '#ffd60a', 32);
      },
      WHITE: (x, y) => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, cw, ch);
      },
      MILESTONE: (x, y) => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, cw, ch);
        ctx.fillStyle = '#ffb703';
        ctx.fillRect(x, y, cw, ch * 0.35);
        text(x, y + 8, 'DUGGYPUR 12', '#222222', 28);
      },
    };
    for (const [name, draw] of Object.entries(special)) next(name, draw);
    this.texture = finish(c, false, anisotropy);
  }

  uv(name: string): UvRect {
    return this.cells.get(name) ?? this.cells.get('WHITE')!;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
