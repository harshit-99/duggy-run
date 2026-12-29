import { events } from '../core/events';

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  html?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

export interface ButtonOpts {
  /** Extra classes, e.g. 'dr-g dr-big'. */
  cls?: string;
  html: string;
  title?: string;
  onClick: () => void;
}

/** Chunky button that emits the `uiClick` event and never keeps keyboard focus. */
export function button(opts: ButtonOpts): HTMLButtonElement {
  const b = h('button', 'dr-btn' + (opts.cls ? ' ' + opts.cls : ''), opts.html);
  b.type = 'button';
  if (opts.title) {
    b.title = opts.title;
    b.setAttribute('aria-label', opts.title);
  }
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    b.blur();
    if (b.disabled) return;
    events.emit({ type: 'uiClick' });
    opts.onClick();
  });
  return b;
}

/** Text node writer that only touches the DOM when the value changes. */
export class TextSlot {
  private v: string | null = null;
  constructor(readonly el: HTMLElement) {}
  set(s: string): boolean {
    if (s === this.v) return false;
    this.v = s;
    this.el.textContent = s;
    return true;
  }
}

export function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m < 10 ? '0' : ''}${m}:${r < 10 ? '0' : ''}${r}`;
}

export function formatTimePrecise(sec: number): string {
  const t = Math.max(0, sec);
  const tenths = Math.floor((t * 10) % 10);
  return `${formatTime(t)}.${tenths}`;
}

export const fmtInt = (n: number): string => Math.round(n).toLocaleString('en-US');

const reduceMotion = (): boolean =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Quick scale "pop" via the Web Animations API (no layout thrash). */
export function pop(el: Element, scale = 1.28, duration = 280): void {
  if (reduceMotion() || typeof el.animate !== 'function') return;
  el.animate(
    [{ transform: 'scale(1)' }, { transform: `scale(${scale})`, offset: 0.35 }, { transform: 'scale(1)' }],
    { duration, easing: 'cubic-bezier(.3,1.5,.5,1)' },
  );
}

/** Count a number up/down inside `el`. Returns a cancel function. */
export function countTo(
  el: HTMLElement,
  from: number,
  to: number,
  ms: number,
  fmt: (n: number) => string = fmtInt,
  onDone?: () => void,
): () => void {
  let raf = 0;
  const t0 = performance.now();
  if (ms <= 0 || from === to || reduceMotion()) {
    el.textContent = fmt(to);
    onDone?.();
    return () => {};
  }
  const step = (now: number): void => {
    const k = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (k < 1) raf = requestAnimationFrame(step);
    else onDone?.();
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

/** True on touch-first devices (matches the CSS `(pointer: coarse)` query). */
export const isCoarsePointer = (): boolean =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
