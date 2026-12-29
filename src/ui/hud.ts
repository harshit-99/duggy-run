import type { HudData, TurnDir } from '../core/contracts';
import { BIG_CHEVRON, ICONS } from './icons';
import { button, formatTime, h, pop, TextSlot } from './dom';
import { Minimap } from './minimap';

const SVGNS = 'http://www.w3.org/2000/svg';
const TURN_HINT_MS = 2600;

/** Speedometer arc: 240° sweep, drawn with pathLength=100 so dash values are percentages. */
const ARC_D = 'M17.1 69A38 38 0 1 1 82.9 69';

/**
 * In-game HUD. `update()` is called every frame, so it caches every element and only
 * writes to the DOM when a displayed value actually changes.
 */
export class Hud {
  readonly el: HTMLDivElement;
  readonly speedLines: HTMLDivElement;
  private readonly minimap: Minimap;

  private readonly lvl: TextSlot;
  private readonly timer: TextSlot;
  private readonly coins: TextSlot;
  private readonly coinPill: HTMLElement;
  private readonly mission: HTMLElement;
  private readonly gapFill: HTMLElement;
  private readonly gapRunner: HTMLElement;
  private readonly stamFill: HTMLElement;
  private readonly escAlert: HTMLElement;
  private readonly tiredAlert: HTMLElement;
  private readonly catchEl: HTMLElement;
  private readonly catchArc: SVGCircleElement;
  private readonly turnEl: HTMLElement;
  private readonly turnIcon: HTMLElement;
  private readonly turnTxt: TextSlot;
  private readonly speedNum: TextSlot;
  private readonly speedArc: SVGPathElement;
  private readonly nitroEl: HTMLElement;
  private readonly nitroFill: HTMLElement;

  // last written values
  private lLevel = -1;
  private lSec = -1;
  private lCoins = -1;
  private lGapQ = -1;
  private lHue = -1;
  private lStamQ = -1;
  private lEsc = false;
  private lTired = false;
  private lCatchQ = -1;
  private lCatchOn = false;
  private lTurn: TurnDir | null = null;
  private turnShownAt = 0;
  private turnShown = false;
  private lSpeed = -1;
  private lArcQ = -1;
  private lNitroQ = -1;
  private lNitroOn = false;
  private lNitroFull = false;

  private visible = false;
  /** Gauge full-scale (km/h). */
  private gaugeMax = 160;

  constructor(onPause: () => void) {
    this.el = h('div', 'dr-hud');
    this.speedLines = h('div', 'dr-speedlines');

    // ---- top-left: pause + level + timer
    const tl = h('div', 'dr-hud-tl');
    const pauseBtn = button({ cls: 'dr-icon dr-t', html: ICONS.pause, title: 'Pause', onClick: onPause });
    const lvlChip = h('div', 'dr-chip dr-lvlchip', `<span>LVL 1</span>`);
    this.lvl = new TextSlot(lvlChip.firstElementChild as HTMLElement);
    const timeChip = h('div', 'dr-chip', `${ICONS.clock}<span class="dr-timer">00:00</span>`);
    this.timer = new TextSlot(timeChip.querySelector('.dr-timer') as HTMLElement);
    tl.append(pauseBtn, lvlChip, timeChip);

    // ---- top-right: run coins
    const coinWrap = h('div', 'dr-hud-coins');
    this.coinPill = h('div', 'dr-pill', `${ICONS.coin}<span class="dr-num">0</span>`);
    this.coins = new TextSlot(this.coinPill.querySelector('.dr-num') as HTMLElement);
    coinWrap.appendChild(this.coinPill);

    // ---- top-centre: mission + gap meter
    this.mission = h('div', 'dr-mission');
    const title = h('div', 'dr-mission-title dr-out', `${ICONS.paw}<span>CATCH DUGGY!</span>${ICONS.paw}`);
    const gap = h('div', 'dr-gap');
    this.gapFill = h('div', 'dr-gap-fill');
    const run = h('div', 'dr-gap-run');
    this.gapRunner = h('div', 'dr-gap-runner');
    this.gapRunner.appendChild(h('div', 'dr-gap-bike', ICONS.bike));
    run.appendChild(this.gapRunner);
    const dog = h('div', 'dr-gap-dog', ICONS.dog);
    const stam = h('div', 'dr-stam', '<i></i>');
    this.stamFill = stam.firstElementChild as HTMLElement;
    dog.appendChild(stam);
    gap.append(this.gapFill, run, dog);
    this.escAlert = h('div', 'dr-alert dr-esc', 'DUGGY IS ESCAPING!');
    this.tiredAlert = h('div', 'dr-alert dr-tired', 'DUGGY IS TIRED — CATCH HIM!');
    this.mission.append(title, gap, this.escAlert, this.tiredAlert);

    // ---- catch ring
    this.catchEl = h('div', 'dr-catch');
    const ring = h('div', 'dr-catch-ring');
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    const mk = (stroke: string, w: number): SVGCircleElement => {
      const c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('cx', '50');
      c.setAttribute('cy', '50');
      c.setAttribute('r', '40');
      c.setAttribute('fill', 'none');
      c.setAttribute('stroke', stroke);
      c.setAttribute('stroke-width', String(w));
      c.setAttribute('pathLength', '100');
      return c;
    };
    const bgBack = mk('#023047', 22);
    const bg = mk('rgba(255,255,255,0.35)', 12);
    bgBack.setAttribute('fill', 'rgba(2,48,71,0.55)');
    this.catchArc = mk('#7ae582', 12);
    this.catchArc.setAttribute('stroke-linecap', 'round');
    this.catchArc.setAttribute('stroke-dasharray', '0 100');
    svg.append(bgBack, bg, this.catchArc);
    ring.appendChild(svg);
    ring.insertAdjacentHTML('beforeend', ICONS.paw);
    this.catchEl.append(ring, h('div', 'dr-catch-lbl dr-out', 'TAGGING…'));

    // ---- turn hint
    this.turnEl = h('div', 'dr-turn');
    this.turnIcon = h('div', '');
    const turnTxt = h('div', 'dr-turn-txt dr-out', '');
    this.turnTxt = new TextSlot(turnTxt);
    this.turnEl.append(this.turnIcon, turnTxt);

    // ---- bottom-left minimap
    this.minimap = new Minimap();

    // ---- bottom-right speedo + nitro
    const sw = h('div', 'dr-speedo-wrap');
    const speedo = h('div', 'dr-speedo');
    speedo.innerHTML =
      `<svg viewBox="0 0 100 100" aria-hidden="true">` +
      `<defs><linearGradient id="drSpdGrad" x1="0" y1="0" x2="1" y2="0">` +
      `<stop offset="0" stop-color="#7ae582"/><stop offset=".55" stop-color="#ffb703"/><stop offset="1" stop-color="#ff4d4d"/></linearGradient></defs>` +
      `<path d="${ARC_D}" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="9" stroke-linecap="round"/>` +
      ticks() +
      `<path class="dr-spd-arc" d="${ARC_D}" pathLength="100" fill="none" stroke="url(#drSpdGrad)" stroke-width="9" stroke-linecap="round" stroke-dasharray="0 100"/>` +
      `</svg><div class="dr-speed-num">0</div><div class="dr-speed-unit">KM/H</div>`;
    this.speedArc = speedo.querySelector('.dr-spd-arc') as SVGPathElement;
    this.speedNum = new TextSlot(speedo.querySelector('.dr-speed-num') as HTMLElement);
    this.nitroEl = h('div', 'dr-nitro', ICONS.bolt);
    this.nitroFill = h('div', 'dr-nitro-fill');
    this.nitroEl.appendChild(this.nitroFill);
    sw.append(speedo, this.nitroEl);

    this.el.append(this.mission, this.catchEl, this.turnEl, tl, coinWrap, this.minimap.el, sw);
  }

  /** Full-scale of the speed gauge in km/h (e.g. bike top speed with nitro). */
  setGaugeMax(kmh: number): void {
    if (Number.isFinite(kmh) && kmh > 20) this.gaugeMax = kmh;
  }

  show(): void {
    if (this.visible) return;
    this.visible = true;
    this.el.classList.add('dr-on');
    requestAnimationFrame(() => this.minimap.measure());
  }

  hide(): void {
    this.visible = false;
    this.el.classList.remove('dr-on');
    this.speedLines.classList.remove('dr-on');
    this.lNitroOn = false;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** Clear transient state (new run). */
  reset(): void {
    this.lTurn = null;
    this.turnShown = false;
    this.turnShownAt = 0;
    this.turnEl.classList.remove('dr-on', 'dr-left', 'dr-right');
    this.lCatchOn = false;
    this.catchEl.classList.remove('dr-on');
    this.lEsc = false;
    this.lTired = false;
    this.mission.classList.remove('dr-escaping');
    this.escAlert.classList.remove('dr-on');
    this.tiredAlert.classList.remove('dr-on');
    this.lCoins = -1;
    this.speedLines.classList.remove('dr-on');
    this.lNitroOn = false;
    this.nitroEl.classList.remove('dr-active');
  }

  update(d: HudData): void {
    const now = performance.now();

    if (d.level !== this.lLevel) {
      this.lLevel = d.level;
      this.lvl.set(`LVL ${d.level}`);
    }
    const sec = Math.floor(d.time);
    if (sec !== this.lSec) {
      this.lSec = sec;
      this.timer.set(formatTime(sec));
    }
    if (d.runCoins !== this.lCoins) {
      const up = this.lCoins >= 0 && d.runCoins > this.lCoins;
      this.lCoins = d.runCoins;
      this.coins.set(String(d.runCoins));
      if (up) pop(this.coinPill, 1.18, 240);
    }

    // ---- gap meter
    const esc = d.escapeGap > 0 ? d.escapeGap : 1;
    const ratio = Math.min(1, Math.max(0, d.gap / esc));
    const gq = Math.round(ratio * 400);
    if (gq !== this.lGapQ) {
      this.lGapQ = gq;
      const r = gq / 400;
      this.gapFill.style.transform = `scaleX(${Math.max(0.001, r).toFixed(4)})`;
      this.gapRunner.style.transform = `translateX(${((1 - r) * 100).toFixed(2)}%)`;
      const hue = Math.round(r < 0.5 ? 120 - (r / 0.5) * 72 : 48 - ((r - 0.5) / 0.5) * 48);
      if (hue !== this.lHue) {
        this.lHue = hue;
        this.gapFill.style.backgroundColor = `hsl(${hue} 85% 50%)`;
      }
    }
    const sq = Math.round(Math.min(1, Math.max(0, d.dogStamina)) * 50);
    if (sq !== this.lStamQ) {
      this.lStamQ = sq;
      this.stamFill.style.transform = `scaleX(${(sq / 50).toFixed(3)})`;
    }
    const escaping = ratio > 0.75;
    if (escaping !== this.lEsc) {
      this.lEsc = escaping;
      this.mission.classList.toggle('dr-escaping', escaping);
      this.escAlert.classList.toggle('dr-on', escaping);
    }
    const tired = d.dogTired && !escaping;
    if (tired !== this.lTired) {
      this.lTired = tired;
      this.tiredAlert.classList.toggle('dr-on', tired);
    }

    // ---- catch ring
    const cp = Math.min(1, Math.max(0, d.catchProgress));
    const catchOn = cp > 0.001;
    if (catchOn !== this.lCatchOn) {
      this.lCatchOn = catchOn;
      this.catchEl.classList.toggle('dr-on', catchOn);
    }
    const cq = Math.round(cp * 100);
    if (cq !== this.lCatchQ) {
      this.lCatchQ = cq;
      this.catchArc.setAttribute('stroke-dasharray', `${cq} 100`);
    }

    // ---- turn hint
    if (d.turnHint !== this.lTurn) {
      this.lTurn = d.turnHint;
      if (d.turnHint === 'left' || d.turnHint === 'right') {
        this.turnIcon.innerHTML = BIG_CHEVRON(d.turnHint);
        this.turnTxt.set(d.turnHint === 'left' ? 'DUGGY TURNS LEFT!' : 'DUGGY TURNS RIGHT!');
        this.turnEl.classList.remove('dr-left', 'dr-right', 'dr-on');
        void this.turnEl.offsetWidth; // restart the pop-in animation
        this.turnEl.classList.add('dr-on', d.turnHint === 'left' ? 'dr-left' : 'dr-right');
        this.turnShown = true;
        this.turnShownAt = now;
      }
    }
    if (this.turnShown) {
      const age = now - this.turnShownAt;
      const active = this.lTurn === 'left' || this.lTurn === 'right';
      // Visible for TURN_HINT_MS, or until the hint clears (but at least ~0.9 s).
      if (age > TURN_HINT_MS || (!active && age > 900)) this.hideTurn();
    }

    // ---- speedometer
    const kmh = Math.max(0, Math.round(Math.abs(d.speedKmh)));
    if (kmh !== this.lSpeed) {
      this.lSpeed = kmh;
      this.speedNum.set(String(kmh));
      const aq = Math.round(Math.min(1, kmh / this.gaugeMax) * 100);
      if (aq !== this.lArcQ) {
        this.lArcQ = aq;
        this.speedArc.setAttribute('stroke-dasharray', `${aq} 100`);
      }
    }
    const nq = Math.round(Math.min(1, Math.max(0, d.nitro)) * 200);
    if (nq !== this.lNitroQ) {
      this.lNitroQ = nq;
      this.nitroFill.style.transform = `scaleX(${Math.max(0.001, nq / 200).toFixed(3)})`;
      const full = nq >= 199;
      if (full !== this.lNitroFull) {
        this.lNitroFull = full;
        this.nitroEl.classList.toggle('dr-full', full);
      }
    }
    if (d.nitroActive !== this.lNitroOn) {
      this.lNitroOn = d.nitroActive;
      this.nitroEl.classList.toggle('dr-active', d.nitroActive);
      this.speedLines.classList.toggle('dr-on', d.nitroActive);
    }

    // ---- minimap
    if (this.visible) this.minimap.draw(d.minimap, now);
  }

  private hideTurn(): void {
    this.turnShown = false;
    this.turnEl.classList.remove('dr-on', 'dr-left', 'dr-right');
  }

  dispose(): void {
    this.minimap.dispose();
  }
}

function ticks(): string {
  let s = '';
  for (let i = 0; i <= 8; i++) {
    const a = ((150 + (240 * i) / 8) * Math.PI) / 180;
    const r1 = i % 2 === 0 ? 28 : 30.5;
    const r2 = 33;
    const x1 = 50 + Math.cos(a) * r1;
    const y1 = 50 + Math.sin(a) * r1;
    const x2 = 50 + Math.cos(a) * r2;
    const y2 = 50 + Math.sin(a) * r2;
    s += `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="rgba(255,255,255,.55)" stroke-width="${i % 2 === 0 ? 2.6 : 1.6}" stroke-linecap="round"/>`;
  }
  return s;
}
