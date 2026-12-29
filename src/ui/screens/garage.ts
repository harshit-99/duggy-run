import { MAX_UPGRADE } from '../../core/contracts';
import type { BikeDef, BikeStats, UpgradeKind, UpgradeLevels } from '../../core/contracts';
import { events } from '../../core/events';
import { BIKES, getBikeStats } from '../../sim/progress/bikes';
import { progress } from '../../sim/progress/progress';
import { ICONS } from '../icons';
import { button, fmtInt, h } from '../dom';
import { CoinPill, Layer } from './common';

type StatKey = 'speed' | 'accel' | 'handling' | 'nitro';

const STAT_LABELS: [StatKey, string][] = [
  ['speed', 'SPEED'],
  ['accel', 'ACCEL'],
  ['handling', 'HANDLING'],
  ['nitro', 'NITRO'],
];

const UPGRADES: { kind: UpgradeKind; name: string; icon: string }[] = [
  { kind: 'engine', name: 'ENGINE', icon: ICONS.engine },
  { kind: 'handling', name: 'HANDLING', icon: ICONS.handling },
  { kind: 'nitro', name: 'NITRO', icon: ICONS.bolt },
];

const MAXED: UpgradeLevels = { engine: MAX_UPGRADE, handling: MAX_UPGRADE, nitro: MAX_UPGRADE };

const statValue = (s: BikeStats, k: StatKey): number => {
  switch (k) {
    case 'speed':
      return s.topSpeed;
    case 'accel':
      return s.accel;
    case 'handling':
      return s.handling * (0.5 + 0.5 * s.grip);
    case 'nitro':
      return s.nitroCapacity * s.nitroBoost;
  }
};

const hex = (c: number): string => `#${(c >>> 0).toString(16).padStart(6, '0').slice(-6)}`;

export class GarageScreen extends Layer {
  readonly coins = new CoinPill();
  readonly backBtn: HTMLButtonElement;
  private readonly side: HTMLDivElement;
  private readonly cards: HTMLDivElement;
  private best: Record<StatKey, number> | null = null;
  private raf = 0;
  private pendingPop: string | null = null;

  constructor(
    private readonly onChanged: () => void,
    onBack: () => void,
  ) {
    super('dr-garage');
    const top = h('div', 'dr-topbar dr-dropin');
    this.backBtn = button({ cls: 'dr-o', html: `${ICONS.back}<span>BACK</span>`, onClick: () => onBack() });
    const title = h('div', 'dr-title', 'GARAGE');
    top.append(this.backBtn, title, this.coins.el);
    this.side = h('div', 'dr-panel dr-garage-side dr-slidein-r');
    this.cards = h('div', 'dr-cards dr-slidein-b');
    this.el.append(top, this.side, this.cards);
  }

  override show(): void {
    this.render();
    super.show();
  }

  /** Re-render on the next frame (coalesces multiple progress changes). */
  requestRender(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.visible) this.render();
    });
  }

  private bestStats(): Record<StatKey, number> {
    if (this.best) return this.best;
    const best: Record<StatKey, number> = { speed: 1e-6, accel: 1e-6, handling: 1e-6, nitro: 1e-6 };
    for (const def of BIKES) {
      const s = getBikeStats(def, MAXED);
      for (const [k] of STAT_LABELS) best[k] = Math.max(best[k], statValue(s, k));
    }
    this.best = best;
    return best;
  }

  render(): void {
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    const d = progress.data;
    this.coins.set(d.coins);
    const best = this.bestStats();
    const selected = BIKES.find((b) => b.id === d.selectedBike) ?? BIKES[0];

    // ---- bike cards
    this.cards.replaceChildren();
    for (const def of BIKES) this.cards.appendChild(this.card(def, def === selected, best));

    // ---- customise panel for the selected bike
    this.side.replaceChildren();
    if (selected) this.buildSide(selected);

    if (this.pendingPop) {
      const el = this.el.querySelector(`[data-key="${this.pendingPop}"]`);
      if (el) {
        el.classList.remove('dr-flashpop');
        void (el as HTMLElement).offsetWidth;
        el.classList.add('dr-flashpop');
      }
      this.pendingPop = null;
    }
  }

  private card(def: BikeDef, isSel: boolean, best: Record<StatKey, number>): HTMLDivElement {
    const owned = progress.ownsBike(def.id);
    const card = h('div', 'dr-panel dr-card' + (isSel ? ' dr-sel' : ''));
    card.dataset.key = `card-${def.id}`;
    const colorIdx = progress.data.bikeColor[def.id] ?? 0;
    const col = hex(def.colors[colorIdx] ?? def.colors[0] ?? 0xfb8500);

    const badge = h('div', 'dr-card-badge', ICONS.bike);
    badge.style.color = col;
    const name = h('div', 'dr-card-name');
    name.textContent = def.name;

    const desc = h('div', 'dr-card-desc');
    desc.textContent = def.description;

    const cur = getBikeStats(def, progress.getUpgrades(def.id));
    const pot = getBikeStats(def, MAXED);
    const bars = h('div', 'dr-bars');
    for (const [k, label] of STAT_LABELS) {
      const c = Math.max(0.05, Math.min(1, statValue(cur, k) / best[k]));
      const p = Math.max(c, Math.min(1, statValue(pot, k) / best[k]));
      bars.insertAdjacentHTML(
        'beforeend',
        `<div class="dr-bar"><span>${label}</span><div class="dr-bar-track">` +
          `<div class="dr-bar-pot" style="transform:scaleX(${p.toFixed(3)})"></div>` +
          `<div class="dr-bar-cur" style="transform:scaleX(${c.toFixed(3)})"></div></div></div>`,
      );
    }

    let action: HTMLElement;
    if (owned && isSel) {
      action = h('div', 'dr-btn dr-g dr-wide', `${ICONS.check}<span>SELECTED</span>`);
      action.style.pointerEvents = 'none';
    } else if (owned) {
      action = button({
        cls: 'dr-t dr-wide',
        html: `<span>SELECT</span>`,
        onClick: () => {
          progress.selectBike(def.id);
          this.changed(`card-${def.id}`);
        },
      });
    } else {
      const afford = progress.data.coins >= def.price;
      const b = button({
        cls: 'dr-o dr-wide' + (afford ? ' dr-pulse' : ''),
        html: `${afford ? ICONS.coin : ICONS.lock}<span>${def.price > 0 ? fmtInt(def.price) : 'FREE'}</span>`,
        title: `Buy ${def.name}`,
        onClick: () => {
          if (progress.buyBike(def.id)) {
            progress.selectBike(def.id);
            this.changed(`card-${def.id}`);
          }
        },
      });
      b.disabled = !afford;
      action = b;
    }

    card.append(badge, name, desc, bars, action);
    return card;
  }

  private buildSide(def: BikeDef): void {
    const name = h('div', 'dr-bname');
    name.textContent = def.name;

    const paintH = h('h3', '', `${ICONS.paw}<span>PAINT</span>`);
    const sw = h('div', 'dr-swatches');
    const cur = progress.data.bikeColor[def.id] ?? 0;
    def.colors.forEach((c, i) => {
      const b = h('button', 'dr-swatch' + (i === cur ? ' dr-sel' : ''), i === cur ? ICONS.check : '');
      b.type = 'button';
      b.style.background = hex(c);
      b.setAttribute('aria-label', `Colour ${i + 1}`);
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.blur();
        if (i === (progress.data.bikeColor[def.id] ?? 0)) return;
        events.emit({ type: 'uiClick' });
        progress.setBikeColor(def.id, i);
        this.changed('paint');
      });
      sw.appendChild(b);
    });
    sw.dataset.key = 'paint';

    const upH = h('h3', '', `${ICONS.gear}<span>UPGRADES</span>`);
    this.side.append(name, paintH, sw, upH);

    const lv = progress.getUpgrades(def.id);
    const owned = progress.ownsBike(def.id);
    for (const u of UPGRADES) {
      const level = Math.max(0, Math.min(MAX_UPGRADE, lv[u.kind] ?? 0));
      const row = h('div', 'dr-upg');
      row.dataset.key = `upg-${u.kind}`;
      let pips = '';
      for (let i = 0; i < MAX_UPGRADE; i++) pips += `<span class="dr-pip${i < level ? ' dr-lit' : ''}"></span>`;
      row.innerHTML = `${u.icon}<span class="dr-upg-name">${u.name}</span><div class="dr-pips">${pips}</div>`;
      const cost = progress.upgradeCost(def.id, u.kind);
      if (cost === null) {
        const max = h('div', 'dr-btn dr-g', `<span>MAX</span>`);
        max.style.pointerEvents = 'none';
        row.appendChild(max);
      } else {
        const afford = owned && progress.data.coins >= cost;
        const b = button({
          cls: 'dr-o',
          html: `${afford ? ICONS.coin : ICONS.lock}<span>${fmtInt(cost)}</span>`,
          title: `Upgrade ${u.name.toLowerCase()}`,
          onClick: () => {
            if (progress.buyUpgrade(def.id, u.kind)) this.changed(`upg-${u.kind}`);
          },
        });
        b.disabled = !afford;
        row.appendChild(b);
      }
      this.side.appendChild(row);
    }
  }

  private changed(popKey: string): void {
    this.pendingPop = popKey;
    this.onChanged();
    this.requestRender();
  }
}
