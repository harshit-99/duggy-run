/** Inline SVG icons (no emoji, no external assets). All are 1em × 1em by default. */

const D = '#023047';

const svg = (viewBox: string, body: string, cls = ''): string =>
  `<svg class="dr-ico${cls ? ' ' + cls : ''}" viewBox="${viewBox}" aria-hidden="true" focusable="false">${body}</svg>`;

const f = (n: number): string => n.toFixed(2);

function starPoints(cx: number, cy: number, ro: number, ri: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? ro : ri;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${f(cx + Math.cos(a) * r)},${f(cy + Math.sin(a) * r)}`);
  }
  return pts.join(' ');
}

const STAR_PTS = starPoints(50, 53, 47, 21);
const COIN_STAR = starPoints(50, 52, 19, 8.5);

const gearTeeth = (): string => {
  let s = '';
  for (let i = 0; i < 8; i++) {
    s += `<rect x="41" y="3" width="18" height="22" rx="4" transform="rotate(${i * 45} 50 50)"/>`;
  }
  return s;
};

export const ICONS = {
  paw: svg(
    '0 0 100 100',
    `<g fill="currentColor"><path d="M50 50c-14 0-28 16-28 28 0 9 7 13 15 13 5 0 9-3 13-3s8 3 13 3c8 0 15-4 15-13 0-12-14-28-28-28z"/>` +
      `<ellipse cx="20" cy="45" rx="9" ry="12" transform="rotate(-25 20 45)"/>` +
      `<ellipse cx="37" cy="24" rx="9" ry="12.5" transform="rotate(-8 37 24)"/>` +
      `<ellipse cx="63" cy="24" rx="9" ry="12.5" transform="rotate(8 63 24)"/>` +
      `<ellipse cx="80" cy="45" rx="9" ry="12" transform="rotate(25 80 45)"/></g>`,
  ),
  coin: svg(
    '0 0 100 100',
    `<circle cx="50" cy="50" r="45" fill="#ffb703" stroke="${D}" stroke-width="8"/>` +
      `<circle cx="50" cy="50" r="31" fill="#ffd166" stroke="#fb8500" stroke-width="6"/>` +
      `<polygon points="${COIN_STAR}" fill="#fb8500"/>` +
      `<path d="M24 38a28 28 0 0 1 18-16" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".85"/>`,
    'dr-coin',
  ),
  star: svg(
    '0 0 100 100',
    `<polygon points="${STAR_PTS}" fill="currentColor" stroke="${D}" stroke-width="7" stroke-linejoin="round"/>`,
  ),
  bike: svg(
    '0 0 120 80',
    `<g fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">` +
      `<circle cx="24" cy="56" r="16"/><circle cx="96" cy="56" r="16"/>` +
      `<path d="M24 56l22-20h30l20 20"/><path d="M40 28h24"/><path d="M78 38l8-20h12"/></g>` +
      `<path d="M50 36h26l-6 12H56z" fill="currentColor"/>`,
    'dr-ico-bike',
  ),
  dog: svg(
    '0 0 100 100',
    `<g stroke="${D}" stroke-width="5" stroke-linejoin="round">` +
      `<path d="M22 20c-12 4-16 22-12 36 3 9 12 6 14-2l6-26z" fill="#8a4b1c"/>` +
      `<path d="M78 20c12 4 16 22 12 36-3 9-12 6-14-2l-6-26z" fill="#8a4b1c"/>` +
      `<ellipse cx="50" cy="52" rx="30" ry="32" fill="#d08a43"/>` +
      `<ellipse cx="50" cy="70" rx="17" ry="13" fill="#f6d7a7"/></g>` +
      `<ellipse cx="50" cy="62" rx="8" ry="5.5" fill="${D}"/>` +
      `<circle cx="38" cy="47" r="5" fill="${D}"/><circle cx="62" cy="47" r="5" fill="${D}"/>` +
      `<circle cx="39.6" cy="45.4" r="1.7" fill="#fff"/><circle cx="63.6" cy="45.4" r="1.7" fill="#fff"/>` +
      `<path d="M46 76q4 9 8 0" fill="#ff6b81" stroke="${D}" stroke-width="3"/>`,
  ),
  gear: svg(
    '0 0 100 100',
    `<g fill="currentColor">${gearTeeth()}<path fill-rule="evenodd" d="M18 50a32 32 0 1 0 64 0a32 32 0 1 0-64 0zM38 50a12 12 0 1 1 24 0a12 12 0 1 1-24 0z"/></g>`,
  ),
  pause: svg(
    '0 0 100 100',
    `<g fill="currentColor"><rect x="22" y="16" width="20" height="68" rx="6"/><rect x="58" y="16" width="20" height="68" rx="6"/></g>`,
  ),
  play: svg(
    '0 0 100 100',
    `<path d="M28 14L84 50 28 86z" fill="currentColor" stroke="currentColor" stroke-width="10" stroke-linejoin="round"/>`,
  ),
  chevronRight: svg(
    '0 0 100 100',
    `<path d="M32 12l40 38-40 38" fill="none" stroke="currentColor" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>`,
  ),
  chevronLeft: svg(
    '0 0 100 100',
    `<path d="M68 12L28 50l40 38" fill="none" stroke="currentColor" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>`,
  ),
  arrowUp: svg(
    '0 0 100 100',
    `<path d="M50 10L88 56H62v34H38V56H12z" fill="currentColor" stroke-linejoin="round"/>`,
  ),
  arrowDown: svg(
    '0 0 100 100',
    `<path d="M50 90L88 44H62V10H38v34H12z" fill="currentColor" stroke-linejoin="round"/>`,
  ),
  back: svg(
    '0 0 100 100',
    `<path d="M44 16L10 50l34 34M14 50h76" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
  ),
  home: svg(
    '0 0 100 100',
    `<path d="M50 10L6 48h13v40h24V64h14v24h24V48h13z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>`,
  ),
  retry: svg(
    '0 0 100 100',
    `<path d="M80 52a30 30 0 1 1-9-21" fill="none" stroke="currentColor" stroke-width="14" stroke-linecap="round"/>` +
      `<path d="M58 14l30 6-10 28z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>`,
  ),
  video: svg(
    '0 0 100 100',
    `<rect x="6" y="24" width="62" height="52" rx="12" fill="currentColor"/><path d="M72 44l22-14v40L72 56z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>` +
      `<path d="M30 38l18 12-18 12z" fill="#fb8500"/>`,
  ),
  lock: svg(
    '0 0 100 100',
    `<path d="M30 44V32a20 20 0 0 1 40 0v12" fill="none" stroke="currentColor" stroke-width="12"/><rect x="18" y="42" width="64" height="48" rx="10" fill="currentColor"/>`,
  ),
  check: svg(
    '0 0 100 100',
    `<path d="M14 52l24 24 48-52" fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>`,
  ),
  gift: svg(
    '0 0 100 100',
    `<g stroke="${D}" stroke-width="6" stroke-linejoin="round">` +
      `<rect x="14" y="44" width="72" height="48" rx="6" fill="#e63946"/><rect x="8" y="30" width="84" height="18" rx="5" fill="#ff5d6c"/>` +
      `<rect x="42" y="30" width="16" height="62" fill="#ffb703"/>` +
      `<path d="M50 30c-6-16-26-22-28-10s20 10 28 10zM50 30c6-16 26-22 28-10s-20 10-28 10z" fill="#ffb703"/></g>`,
  ),
  speaker: svg(
    '0 0 100 100',
    `<path d="M10 38h18l24-20v64L28 62H10z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>` +
      `<path d="M64 34a20 20 0 0 1 0 32M74 22a36 36 0 0 1 0 56" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round"/>`,
  ),
  music: svg(
    '0 0 100 100',
    `<path d="M38 74V20l46-10v52" fill="none" stroke="currentColor" stroke-width="10" stroke-linejoin="round"/>` +
      `<ellipse cx="27" cy="76" rx="15" ry="12" fill="currentColor"/><ellipse cx="73" cy="66" rx="15" ry="12" fill="currentColor"/>`,
  ),
  eye: svg(
    '0 0 100 100',
    `<path d="M6 50q44-50 88 0-44 50-88 0z" fill="currentColor"/><circle cx="50" cy="50" r="16" fill="${D}"/><circle cx="56" cy="44" r="5" fill="#fff"/>`,
  ),
  bolt: svg('0 0 100 100', `<path d="M60 4L16 58h30l-8 38 46-56H54z" fill="currentColor" stroke-linejoin="round"/>`),
  engine: svg(
    '0 0 100 100',
    `<path d="M12 70a38 38 0 1 1 76 0" fill="none" stroke="currentColor" stroke-width="12" stroke-linecap="round"/>` +
      `<path d="M50 70L72 36" stroke="currentColor" stroke-width="10" stroke-linecap="round"/><circle cx="50" cy="70" r="10" fill="currentColor"/>`,
  ),
  handling: svg(
    '0 0 100 100',
    `<circle cx="50" cy="50" r="36" fill="none" stroke="currentColor" stroke-width="11"/>` +
      `<path d="M16 46q34-14 68 0M50 50v36" stroke="currentColor" stroke-width="10" fill="none" stroke-linecap="round"/><circle cx="50" cy="50" r="10" fill="currentColor"/>`,
  ),
  clock: svg(
    '0 0 100 100',
    `<circle cx="50" cy="52" r="38" fill="none" stroke="currentColor" stroke-width="11"/><path d="M50 30v24l14 10" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`,
  ),
  ramp: svg('0 0 100 100', `<path d="M8 84h84V30z" fill="currentColor" stroke="currentColor" stroke-width="6" stroke-linejoin="round"/>`),
  crash: svg(
    '0 0 100 100',
    `<polygon points="50,4 60,34 94,22 72,50 96,74 62,68 54,96 42,68 8,82 28,52 4,26 38,34" fill="currentColor" stroke-linejoin="round"/>`,
  ),
  wind: svg(
    '0 0 100 100',
    `<path d="M8 36h56a12 12 0 1 0-12-12M8 56h74a12 12 0 1 1-12 12M8 76h36" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round"/>`,
  ),
} as const;

export type IconName = keyof typeof ICONS;

/** Simple dark outline arrow used for the minimap / turn hints in CSS-only contexts. */
export const BIG_CHEVRON = (dir: 'left' | 'right'): string =>
  svg(
    '0 0 140 100',
    dir === 'right'
      ? `<g stroke="${D}" stroke-width="9" stroke-linejoin="round"><path d="M10 14h40l40 36-40 36H10l40-36z" fill="#ffb703"/><path d="M60 14h30l40 36-40 36H60l40-36z" fill="#fb8500"/></g>`
      : `<g stroke="${D}" stroke-width="9" stroke-linejoin="round"><path d="M130 14H90L50 50l40 36h40L90 50z" fill="#ffb703"/><path d="M80 14H50L10 50l40 36h30L40 50z" fill="#fb8500"/></g>`,
    'dr-bigchev',
  );
