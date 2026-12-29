import { ICONS } from '../icons';
import { h } from '../dom';
import { Layer } from './common';

/** The stylised "DUGGY RUN" logo (CSS lettering + paw prints). */
export function logo(): HTMLDivElement {
  const el = h('div', 'dr-logo');
  const l1 = h('div', 'dr-logo-l1');
  const rot = [-7, 4, -3, 6, -5];
  'DUGGY'.split('').forEach((ch, i) => {
    const s = h('span');
    s.textContent = ch;
    s.style.setProperty('--i', String(i));
    s.style.setProperty('--r', `${rot[i % rot.length]}deg`);
    l1.appendChild(s);
  });
  const l2 = h('div', 'dr-logo-l2', `${ICONS.paw}<b>RUN</b>${ICONS.paw}`);
  const dog = h('div', 'dr-logo-dog', ICONS.dog);
  el.append(l1, l2, dog);
  return el;
}

export class LoadingScreen extends Layer {
  private readonly fill: HTMLDivElement;
  private readonly pct: HTMLDivElement;
  private last = -1;

  constructor() {
    super('dr-loading');
    const bar = h('div', 'dr-loadbar');
    this.fill = h('div', 'dr-loadfill');
    this.pct = h('div', 'dr-loadtxt dr-out-s', 'LOADING…');
    bar.append(this.fill, this.pct);
    const dog = h('div', 'dr-loaddog', ICONS.dog);
    const hint = h('div', 'dr-loadhint dr-out-s', 'Getting Duggy ready to run…');
    this.el.append(logo(), dog, bar, hint);
  }

  set(p: number): void {
    const v = Math.round(Math.min(1, Math.max(0, p)) * 100);
    if (v === this.last) return;
    this.last = v;
    this.fill.style.transform = `scaleX(${(v / 100).toFixed(3)})`;
    this.pct.textContent = `LOADING… ${v}%`;
  }
}
