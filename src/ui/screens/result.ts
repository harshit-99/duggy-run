import type { RunResult } from '../../core/contracts';
import { ICONS } from '../icons';
import { button, countTo, fmtInt, formatTimePrecise, h, pop } from '../dom';
import { CoinPill, Layer, ribbon } from './common';

export interface ResultCallbacks {
  onNext(): void;
  onRetry(): void;
  onGarage(): void;
  onMenu(): void;
  onDoubleCoins(): Promise<boolean>;
}

const lit = (svg: string): string => svg.replace('dr-ico', 'dr-ico dr-lit');

export class ResultScreen extends Layer {
  readonly coins = new CoinPill();
  /** Button triggered by Enter / Space. */
  primary: HTMLButtonElement | null = null;
  /** performance.now() when the screen was (re)built – used to ignore early key presses. */
  shownAt = 0;
  private readonly wrap: HTMLDivElement;
  private readonly burst: HTMLDivElement;
  private token = 0;
  private cancelCount: (() => void) | null = null;
  private timers: number[] = [];

  constructor(private readonly cb: ResultCallbacks) {
    super('dr-result-layer');
    const dim = h('div', 'dr-dim');
    this.burst = h('div', 'dr-sunburst');
    this.wrap = h('div', 'dr-modal-wrap');
    const tr = h('div', 'dr-topright dr-dropin');
    tr.appendChild(this.coins.el);
    this.el.append(dim, this.burst, this.wrap, tr);
  }

  build(r: RunResult): void {
    this.token++;
    this.cancelCount?.();
    this.cancelCount = null;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.shownAt = performance.now();

    const caught = r.outcome === 'caught';
    this.burst.classList.toggle('dr-hide', !caught);
    const panel = h('div', 'dr-panel dr-result dr-popin' + (caught ? '' : ' dr-escaped'));
    panel.appendChild(ribbon(caught ? 'YOU CAUGHT DUGGY!' : 'DUGGY ESCAPED!', caught ? 'dr-g' : 'dr-r'));

    const left = h('div', 'dr-result-left');
    const right = h('div', 'dr-actions');

    if (caught) {
      const stars = h('div', 'dr-result-stars');
      for (let i = 0; i < 3; i++) {
        const on = i < r.stars;
        stars.insertAdjacentHTML('beforeend', on ? lit(ICONS.star) : ICONS.star);
        const s = stars.lastElementChild as HTMLElement | null;
        if (s && on) s.style.setProperty('--d', `${0.35 + i * 0.3}s`);
      }
      left.appendChild(stars);
    } else {
      left.appendChild(h('div', 'dr-result-dog dr-sad', ICONS.dog));
    }

    const total = Math.max(0, Math.round(r.runCoins + r.bonusCoins));
    const stats = h('div', 'dr-stats');
    let idx = 0;
    const row = (icon: string, label: string, value: string, extra = ''): HTMLDivElement => {
      const el = h('div', `dr-stat${extra ? ' ' + extra : ''}`, `${icon}<span class="dr-lbl">${label}</span><span class="dr-v">${value}</span>`);
      el.style.setProperty('--d', `${0.25 + idx++ * 0.08}s`);
      stats.appendChild(el);
      return el;
    };
    row(ICONS.clock, 'TIME', formatTimePrecise(r.time));
    row(ICONS.coin, 'ROAD COINS', fmtInt(r.runCoins));
    if (caught) {
      row(ICONS.paw, 'CATCH BONUS', fmtInt(r.bonusCoins));
      row(ICONS.wind, 'NEAR MISSES', fmtInt(r.nearMisses));
      row(ICONS.ramp, 'JUMPS', fmtInt(r.jumps));
    }
    row(ICONS.crash, 'CRASHES', fmtInt(r.crashes));
    const totalRow = row(ICONS.coin, 'TOTAL', `<span class="dr-tv">0</span>`, 'dr-total');
    const totalEl = totalRow.querySelector('.dr-tv') as HTMLSpanElement;
    left.appendChild(stats);

    const tok = this.token;
    this.timers.push(
      window.setTimeout(() => {
        if (tok !== this.token) return;
        this.cancelCount = countTo(totalEl, 0, total, 700, fmtInt, () => pop(totalEl, 1.3, 300));
      }, 250 + idx * 80),
    );

    if (caught) {
      const next = button({
        cls: 'dr-g dr-big dr-wide dr-shine dr-pulse',
        html: `<span>NEXT LEVEL</span>${ICONS.chevronRight}`,
        onClick: () => this.cb.onNext(),
      });
      this.primary = next;
      right.appendChild(next);
      if (total > 0) {
        const x2 = button({
          cls: 'dr-o dr-wide dr-x2 dr-pulse',
          html: `${ICONS.video}<span>x2 COINS</span>`,
          onClick: () => void this.doubleCoins(x2, totalEl, total, tok),
        });
        right.appendChild(x2);
      }
      const small = h('div', 'dr-row');
      small.append(
        button({ cls: 'dr-t dr-sm', html: `${ICONS.retry}<span>RETRY</span>`, onClick: () => this.cb.onRetry() }),
        button({ cls: 'dr-t dr-sm', html: `${ICONS.bike}<span>GARAGE</span>`, onClick: () => this.cb.onGarage() }),
        button({ cls: 'dr-dk dr-sm', html: `${ICONS.home}<span>MENU</span>`, onClick: () => this.cb.onMenu() }),
      );
      right.appendChild(small);
    } else {
      const hint = h('div', 'dr-result-hint', `${ICONS.bike}<span>Upgrade your bike in the GARAGE!</span>`);
      const retry = button({
        cls: 'dr-g dr-big dr-wide dr-shine dr-pulse',
        html: `${ICONS.retry}<span>RETRY</span>`,
        onClick: () => this.cb.onRetry(),
      });
      this.primary = retry;
      const small = h('div', 'dr-row');
      small.append(
        button({ cls: 'dr-o dr-sm', html: `${ICONS.bike}<span>GARAGE</span>`, onClick: () => this.cb.onGarage() }),
        button({ cls: 'dr-dk dr-sm', html: `${ICONS.home}<span>MENU</span>`, onClick: () => this.cb.onMenu() }),
      );
      right.append(hint, retry, small);
    }

    panel.append(left, right);
    this.wrap.replaceChildren(panel);
  }

  private async doubleCoins(btn: HTMLButtonElement, totalEl: HTMLElement, total: number, tok: number): Promise<void> {
    btn.disabled = true;
    btn.classList.remove('dr-pulse');
    let ok = false;
    try {
      ok = await this.cb.onDoubleCoins();
    } catch {
      ok = false;
    }
    if (tok !== this.token) return;
    if (ok) {
      btn.innerHTML = `${ICONS.check}<span>DOUBLED!</span>`;
      this.cancelCount?.();
      this.cancelCount = countTo(totalEl, total, total * 2, 900, fmtInt, () => pop(totalEl, 1.4, 340));
    } else {
      btn.disabled = false;
      btn.classList.add('dr-pulse');
    }
  }
}
