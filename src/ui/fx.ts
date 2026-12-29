import { ICONS } from './icons';
import { h } from './dom';

const MAX_TOASTS = 4;
const TOAST_MS = 1700;

/** Centre flash banners, stacking toasts and the intro "skip" hint. */
export class Fx {
  readonly el: HTMLDivElement;
  private readonly toasts: HTMLDivElement;
  private readonly skip: HTMLDivElement;
  private flashEl: HTMLDivElement | null = null;
  private flashTimers: number[] = [];

  constructor() {
    this.el = h('div', 'dr-fx');
    this.toasts = h('div', 'dr-toasts');
    this.skip = h(
      'div',
      'dr-skip',
      `${ICONS.chevronRight}<span class="dr-key-only">PRESS ANY KEY TO SKIP</span><span class="dr-touch-only">TAP TO SKIP</span>`,
    );
    this.el.append(this.toasts, this.skip);
  }

  flash(text: string, kind: 'info' | 'good' | 'bad' = 'info', duration = 1.3): void {
    this.clearFlash();
    const el = h('div', `dr-flash dr-${kind}`);
    const span = h('span');
    span.textContent = text;
    el.appendChild(span);
    this.el.appendChild(el);
    this.flashEl = el;
    const ms = Math.max(400, duration * 1000);
    this.flashTimers.push(
      window.setTimeout(() => el.classList.add('dr-out'), ms - 300),
      window.setTimeout(() => {
        el.remove();
        if (this.flashEl === el) this.flashEl = null;
      }, ms),
    );
  }

  toast(text: string): void {
    const t = h('div', 'dr-toast');
    t.textContent = text;
    this.toasts.appendChild(t);
    while (this.toasts.childElementCount > MAX_TOASTS) this.toasts.firstElementChild?.remove();
    window.setTimeout(() => t.classList.add('dr-out'), TOAST_MS);
    window.setTimeout(() => t.remove(), TOAST_MS + 380);
  }

  showSkip(v: boolean): void {
    this.skip.classList.toggle('dr-on', v);
  }

  clear(): void {
    this.clearFlash();
    this.toasts.replaceChildren();
    this.skip.classList.remove('dr-on');
  }

  private clearFlash(): void {
    for (const id of this.flashTimers) clearTimeout(id);
    this.flashTimers = [];
    this.flashEl?.remove();
    this.flashEl = null;
  }
}

/**
 * Coins burst out of `from` (viewport rect) and fly into `to`. Resolves when the last coin lands.
 * `layer` must be a full-viewport element (the UI root's burst layer).
 */
export function coinBurst(layer: HTMLElement, from: DOMRect, to: HTMLElement, count = 14): Promise<void> {
  const tr = to.getBoundingClientRect();
  const lr = layer.getBoundingClientRect();
  const x0 = from.left + from.width / 2 - lr.left;
  const y0 = from.top + from.height / 2 - lr.top;
  const x1 = tr.left + Math.min(tr.width, tr.height) / 2 - lr.left;
  const y1 = tr.top + tr.height / 2 - lr.top;
  const spread = Math.max(60, Math.min(lr.width, lr.height) * 0.22);
  const probe = h('div', '', ICONS.coin);
  layer.appendChild(probe);
  const coinEl = probe.firstElementChild as HTMLElement | null;
  const size = coinEl ? coinEl.getBoundingClientRect().width : 30;
  probe.remove();
  const half = size / 2;
  if (typeof layer.animate !== 'function') return Promise.resolve();

  const done: Promise<void>[] = [];
  for (let i = 0; i < count; i++) {
    const wrap = h('div', '', ICONS.coin);
    const c = wrap.firstElementChild as HTMLElement;
    layer.appendChild(c);
    const ang = (i / count) * Math.PI * 2 + Math.random() * 0.5;
    const r = spread * (0.45 + Math.random() * 0.55);
    const mx = x0 + Math.cos(ang) * r;
    const my = y0 + Math.sin(ang) * r * 0.75;
    const t = (x: number, y: number, s: number, rot: number): string =>
      `translate(${(x - half).toFixed(1)}px,${(y - half).toFixed(1)}px) scale(${s}) rotate(${rot}deg)`;
    const anim = c.animate(
      [
        { transform: t(x0, y0, 0.2, 0), opacity: 0 },
        { transform: t(mx, my, 1.15, 180), opacity: 1, offset: 0.35, easing: 'cubic-bezier(.5,0,.8,.4)' },
        { transform: t(mx, my - 8, 1.0, 240), opacity: 1, offset: 0.5, easing: 'cubic-bezier(.6,0,.9,.5)' },
        { transform: t(x1, y1, 0.55, 540), opacity: 0.9 },
      ],
      { duration: 1000 + Math.random() * 250, delay: i * 35, easing: 'linear', fill: 'both' },
    );
    done.push(
      new Promise<void>((res) => {
        const fin = (): void => {
          c.remove();
          res();
        };
        anim.onfinish = fin;
        anim.oncancel = fin;
      }),
    );
  }
  return Promise.all(done).then(() => undefined);
}
