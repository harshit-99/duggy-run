import { getLevelConfig, THEME_NAMES } from '../../game/levels';
import { progress } from '../../sim/progress/progress';
import { ICONS } from '../icons';
import { button, h } from '../dom';
import { CoinPill, controlsCard, Layer } from './common';
import { logo } from './loading';

export interface MenuCallbacks {
  onPlay(): void;
  onGarage(): void;
  onSettings(): void;
  onDaily(): void;
  onLevelSelected(level: number): void;
}

export class MenuScreen extends Layer {
  readonly coins = new CoinPill();
  readonly playBtn: HTMLButtonElement;
  private readonly playSub: HTMLSpanElement;
  private readonly giftBtn: HTMLButtonElement;
  private readonly levels: HTMLDivElement;
  private readonly levelsWrap: HTMLDivElement;

  constructor(private readonly cb: MenuCallbacks) {
    super('dr-menu');

    const col = h('div', 'dr-menu-col dr-slidein-l');
    this.playBtn = button({
      cls: 'dr-g dr-big dr-play dr-shine dr-pulse',
      html: `${ICONS.play}<span class="dr-col"><span>PLAY</span><span class="dr-sub">LEVEL 1</span></span>`,
      onClick: () => cb.onPlay(),
    });
    this.playSub = this.playBtn.querySelector('.dr-sub') as HTMLSpanElement;
    const row = h('div', 'dr-row');
    row.append(
      button({ cls: 'dr-o', html: `${ICONS.bike}<span>GARAGE</span>`, onClick: () => cb.onGarage() }),
      button({ cls: 'dr-t', html: `${ICONS.gear}<span>SETTINGS</span>`, onClick: () => cb.onSettings() }),
    );
    this.levelsWrap = h('div', 'dr-levels-wrap');
    const lt = h('div', 'dr-levels-title dr-out-s', 'SELECT LEVEL');
    this.levels = h('div', 'dr-levels');
    this.levels.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          this.levels.scrollLeft += e.deltaY;
          e.preventDefault();
        }
      },
      { passive: false },
    );
    this.levelsWrap.append(lt, this.levels);
    col.append(logo(), this.playBtn, row, this.levelsWrap);

    const tr = h('div', 'dr-topright dr-dropin');
    this.giftBtn = button({
      cls: 'dr-icon dr-w dr-gift-btn',
      html: ICONS.gift,
      title: 'Daily reward',
      onClick: () => cb.onDaily(),
    });
    tr.append(this.giftBtn, this.coins.el);

    const card = controlsCard('dr-slidein-r');
    this.el.append(col, tr, card);
  }

  /** Cheap refresh for progress changes while the menu is open. */
  refreshDaily(): void {
    this.giftBtn.classList.toggle('dr-hide', !progress.canClaimDaily());
  }

  render(): void {
    const d = progress.data;
    const highest = Math.max(1, d.highestLevel | 0);
    const current = Math.min(highest, Math.max(1, d.currentLevel | 0));
    const cfg = getLevelConfig(current);
    this.playSub.textContent = `LEVEL ${current} – ${THEME_NAMES[cfg.theme]}`;
    this.coins.set(d.coins, false);
    this.giftBtn.classList.toggle('dr-hide', !progress.canClaimDaily());

    this.levelsWrap.classList.toggle('dr-hide', highest <= 1);
    this.levels.replaceChildren();
    let selEl: HTMLElement | null = null;
    for (let n = 1; n <= highest; n++) {
      const stars = Math.max(0, Math.min(3, d.stars[n] ?? 0));
      let starHtml = '';
      for (let s = 0; s < 3; s++) starHtml += s < stars ? ICONS.star.replace('dr-ico', 'dr-ico dr-lit') : ICONS.star;
      const chip = button({
        cls: 'dr-lvl' + (n === current ? ' dr-sel' : ''),
        html: `<span class="dr-n">${n}</span><span class="dr-stars">${starHtml}</span>`,
        title: `Level ${n} – ${THEME_NAMES[getLevelConfig(n).theme]}`,
        onClick: () => this.cb.onLevelSelected(n),
      });
      if (n === current) selEl = chip;
      this.levels.appendChild(chip);
    }
    if (selEl) {
      const target = selEl;
      requestAnimationFrame(() => {
        const c = this.levels;
        c.style.scrollBehavior = 'auto';
        c.scrollLeft = target.offsetLeft - c.clientWidth / 2 + target.offsetWidth / 2;
        c.style.scrollBehavior = '';
      });
    }
  }
}
