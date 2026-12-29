import { ICONS } from '../icons';
import { countTo, fmtInt, h, pop } from '../dom';

/** Base for full-screen layers toggled with `.dr-on`. */
export class Layer {
  readonly el: HTMLDivElement;
  constructor(cls: string) {
    this.el = h('div', `dr-layer ${cls}`);
  }
  get visible(): boolean {
    return this.el.classList.contains('dr-on');
  }
  show(): void {
    this.el.classList.add('dr-on');
  }
  hide(): void {
    this.el.classList.remove('dr-on');
  }
}

/** Coin counter pill that animates when the value grows. */
export class CoinPill {
  readonly el: HTMLDivElement;
  private readonly num: HTMLSpanElement;
  private value = -1;
  private cancel: (() => void) | null = null;

  constructor() {
    this.el = h('div', 'dr-pill', `${ICONS.coin}<span class="dr-num">0</span>`);
    this.num = this.el.querySelector('.dr-num') as HTMLSpanElement;
  }

  set(n: number, animate = true): void {
    if (n === this.value) return;
    const from = this.value;
    this.value = n;
    this.cancel?.();
    this.cancel = null;
    const shown = this.el.offsetParent !== null;
    if (animate && shown && from >= 0 && n > from) {
      this.cancel = countTo(this.num, from, n, 650, fmtInt, () => pop(this.el, 1.2, 260));
    } else {
      this.num.textContent = fmtInt(n);
    }
  }
}

/** "How to play" controls card (keyboard rows, touch hint on coarse pointers). */
export function controlsCard(extraCls = ''): HTMLDivElement {
  const k = (s: string): string => `<span class="dr-key">${s}</span>`;
  const row = (keys: string[], label: string): string =>
    `<div class="dr-keys">${keys.map(k).join('')}</div><div>${label}</div>`;
  const card = h('div', `dr-panel dr-howto${extraCls ? ' ' + extraCls : ''}`);
  card.innerHTML =
    `<h3>HOW TO PLAY</h3>` +
    `<div class="dr-ctl dr-key-only">` +
    row(['W', ICONS.arrowUp], 'Accelerate') +
    row(['S', ICONS.arrowDown], 'Brake') +
    row(['A', 'D'], 'Steer') +
    row(['SPACE'], 'Drift') +
    row(['SHIFT'], 'Nitro') +
    row(['H'], 'Horn') +
    `</div>` +
    `<div class="dr-ctl dr-touch-only" style="grid-template-columns:1fr">` +
    `<div>Use the on-screen buttons to steer, speed up, brake and fire NITRO.</div></div>` +
    `<div class="dr-ctl-tip">${ICONS.paw}<span>Stay close to tire Duggy out, then tag him!</span></div>`;
  return card;
}

export function ribbon(text: string, color = ''): HTMLDivElement {
  const r = h('div', `dr-ribbon${color ? ' ' + color : ''}`);
  r.textContent = text;
  return r;
}
