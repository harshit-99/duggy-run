import type { IInput, InputState } from '../core/contracts';
import { clamp } from '../core/math';

/** Seconds for digital steering to ramp from centre to full lock. */
export const STEER_RAMP_TIME = 0.12;
/** Seconds for steering to return from full lock to centre (faster than the ramp). */
export const STEER_RETURN_TIME = 0.06;

type ButtonId = 'left' | 'right' | 'gas' | 'brake' | 'nitro' | 'horn';

const GAME_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'KeyH',
  'KeyP',
  'KeyC',
  'Escape',
]);

/** Keys that scroll the host page when not prevented. */
const SCROLL_CODES = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'PageUp', 'PageDown', 'Home', 'End']);

const STYLE_ID = 'dr-touch-style';
const STYLE = `
.dr-touch{position:absolute;inset:0;pointer-events:none;user-select:none;-webkit-user-select:none;
  -webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;font-family:'Baloo 2','Arial Rounded MT Bold','Trebuchet MS',system-ui,sans-serif;}
.dr-touch.dr-hidden{display:none;}
.dr-touch .dr-btn{position:absolute;pointer-events:auto;touch-action:none;box-sizing:border-box;display:flex;
  align-items:center;justify-content:center;flex-direction:column;border-radius:24px;border:4px solid #1d1a2f;
  font-variant-emoji:text;
  background:rgba(255,255,255,0.28);color:#fff;font-weight:900;letter-spacing:1px;line-height:1;
  text-shadow:0 2px 0 #1d1a2f,2px 0 0 #1d1a2f,-2px 0 0 #1d1a2f,0 -2px 0 #1d1a2f;
  box-shadow:0 6px 0 rgba(29,26,47,0.55),inset 0 -5px 0 rgba(0,0,0,0.12);
  transition:transform 60ms ease-out,background-color 60ms ease-out,box-shadow 60ms ease-out;
  -webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}
.dr-touch .dr-btn.dr-on{transform:translateY(4px) scale(0.94);box-shadow:0 2px 0 rgba(29,26,47,0.55),inset 0 -2px 0 rgba(0,0,0,0.12);}
.dr-touch .dr-steer{width:var(--dr-big);height:var(--dr-big);font-size:calc(var(--dr-big)*0.42);bottom:var(--dr-bottom);}
.dr-touch .dr-left{left:var(--dr-left);}
.dr-touch .dr-right{left:calc(var(--dr-left) + var(--dr-big) + var(--dr-gap));}
.dr-touch .dr-steer.dr-on{background:rgba(142,202,230,0.75);}
.dr-touch .dr-gas{width:var(--dr-big);height:calc(var(--dr-big)*1.18);right:var(--dr-right);bottom:var(--dr-bottom);
  font-size:calc(var(--dr-big)*0.22);background:rgba(76,201,95,0.45);border-radius:28px;}
.dr-touch .dr-gas.dr-on{background:rgba(76,201,95,0.85);}
.dr-touch .dr-brake{width:calc(var(--dr-big)*0.8);height:calc(var(--dr-big)*0.8);
  right:calc(var(--dr-right) + var(--dr-big) + var(--dr-gap));bottom:var(--dr-bottom);
  font-size:calc(var(--dr-big)*0.17);background:rgba(239,71,111,0.45);}
.dr-touch .dr-brake.dr-on{background:rgba(239,71,111,0.85);}
.dr-touch .dr-nitro{width:var(--dr-big);height:calc(var(--dr-big)*0.62);right:var(--dr-right);
  bottom:calc(var(--dr-bottom) + var(--dr-big)*1.18 + var(--dr-gap));font-size:calc(var(--dr-big)*0.19);
  background:rgba(58,134,255,0.45);}
.dr-touch .dr-nitro.dr-on{background:rgba(58,134,255,0.9);}
.dr-touch .dr-horn{width:calc(var(--dr-big)*0.56);height:calc(var(--dr-big)*0.56);border-radius:50%;
  right:calc(var(--dr-right) + var(--dr-big) + var(--dr-gap) + var(--dr-big)*0.12);
  bottom:calc(var(--dr-bottom) + var(--dr-big)*0.8 + var(--dr-gap));font-size:calc(var(--dr-big)*0.26);
  background:rgba(255,183,3,0.5);}
.dr-touch .dr-horn.dr-on{background:rgba(255,183,3,0.95);}
.dr-touch .dr-sub{font-size:0.9em;margin-top:2px;opacity:0.95;}
.dr-touch{--dr-big:clamp(70px,20vmin,118px);--dr-gap:clamp(8px,2.2vmin,16px);
  --dr-bottom:calc(clamp(12px,3.5vmin,26px) + env(safe-area-inset-bottom,0px));
  --dr-left:calc(clamp(12px,3.5vmin,28px) + env(safe-area-inset-left,0px));
  --dr-right:calc(clamp(12px,3.5vmin,28px) + env(safe-area-inset-right,0px));}
`;

interface TouchButton {
  id: ButtonId;
  el: HTMLDivElement;
  pointers: Set<number>;
}

function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) return true;
  } catch {
    // matchMedia unsupported
  }
  return 'ontouchstart' in window;
}

function emptyState(): InputState {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
    hornPressed: false,
    pausePressed: false,
    cameraPressed: false,
    anyPressed: false,
  };
}

/**
 * Keyboard + on-screen touch input.
 *
 * Frame protocol (game loop):
 *   input.update(dt)   – OPTIONAL extra: advances analog steering smoothing by `dt` and
 *                         refreshes `state`. Call before reading `state`.
 *   ...read input.state...
 *   input.endFrame()   – clears edge flags. If `update()` was not called this frame, it
 *                         advances the steering smoothing itself using performance.now().
 */
export class Input implements IInput {
  readonly state: InputState = emptyState();
  /** True when on-screen touch controls are available on this device. */
  get isTouch(): boolean {
    return this.overlay !== null;
  }

  private readonly keys = new Set<string>();
  private readonly buttons = new Map<ButtonId, TouchButton>();
  /** pointerId → button currently held by that pointer. */
  private readonly pointerButton = new Map<number, ButtonId>();
  private overlay: HTMLDivElement | null = null;
  private touchVisible = false;
  private steerValue = 0;
  private updatedThisFrame = false;
  private lastTime = -1;
  private readonly cleanups: Array<() => void> = [];

  constructor(private readonly touchRoot: HTMLElement) {
    if (typeof window === 'undefined') return;
    this.listen(window, 'keydown', this.onKeyDown as EventListener);
    this.listen(window, 'keyup', this.onKeyUp as EventListener);
    this.listen(window, 'blur', this.onBlur);
    this.listen(window, 'pointerdown', this.onWindowPointerDown as EventListener);
    this.listen(window, 'pointermove', this.onPointerMove as EventListener);
    this.listen(window, 'pointerup', this.onPointerEnd as EventListener);
    this.listen(window, 'pointercancel', this.onPointerEnd as EventListener);
    if (typeof document !== 'undefined') this.listen(document, 'visibilitychange', this.onVisibility);
    if (isTouchDevice()) this.createTouchControls();
  }

  /**
   * Advance steering smoothing by `dt` seconds and refresh the derived analog state.
   * Optional – if not called, endFrame() advances the smoothing using wall-clock time.
   */
  update(dt: number): void {
    this.advance(dt);
    this.updatedThisFrame = true;
  }

  endFrame(): void {
    if (!this.updatedThisFrame) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const dt = this.lastTime < 0 ? 1 / 60 : (now - this.lastTime) / 1000;
      this.advance(clamp(dt, 0, 0.1));
    }
    this.updatedThisFrame = false;
    this.lastTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const s = this.state;
    s.hornPressed = false;
    s.pausePressed = false;
    s.cameraPressed = false;
    s.anyPressed = false;
  }

  setTouchControlsVisible(visible: boolean): void {
    this.touchVisible = visible;
    if (!this.overlay) return;
    this.overlay.classList.toggle('dr-hidden', !visible);
    if (!visible) this.releaseTouches();
  }

  reset(): void {
    this.keys.clear();
    this.releaseTouches();
    this.steerValue = 0;
    const s = this.state;
    s.throttle = 0;
    s.brake = 0;
    s.steer = 0;
    s.handbrake = false;
    s.nitro = false;
  }

  dispose(): void {
    for (const c of this.cleanups) c();
    this.cleanups.length = 0;
    this.overlay?.remove();
    this.overlay = null;
    this.buttons.clear();
    this.pointerButton.clear();
    this.keys.clear();
  }

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */

  private held(id: ButtonId): boolean {
    const b = this.buttons.get(id);
    return !!b && b.pointers.size > 0;
  }

  private steerTarget(): number {
    const k = this.keys;
    const left = k.has('KeyA') || k.has('ArrowLeft') || this.held('left');
    const right = k.has('KeyD') || k.has('ArrowRight') || this.held('right');
    return (right ? 1 : 0) - (left ? 1 : 0);
  }

  /** Recompute the digital state immediately (so it is fresh even without update()). */
  private refreshDigital(): void {
    const k = this.keys;
    const s = this.state;
    s.throttle = k.has('KeyW') || k.has('ArrowUp') || this.held('gas') ? 1 : 0;
    s.brake = k.has('KeyS') || k.has('ArrowDown') || this.held('brake') ? 1 : 0;
    s.handbrake = k.has('Space');
    s.nitro = k.has('ShiftLeft') || k.has('ShiftRight') || this.held('nitro');
  }

  private advance(dt: number): void {
    this.refreshDigital();
    const target = this.steerTarget();
    const cur = this.steerValue;
    const returning = target === 0 || cur * target < 0;
    const rate = returning ? 1 / STEER_RETURN_TIME : 1 / STEER_RAMP_TIME;
    const step = rate * Math.max(0, dt);
    const diff = target - cur;
    this.steerValue = Math.abs(diff) <= step ? target : cur + Math.sign(diff) * step;
    this.state.steer = clamp(this.steerValue, -1, 1);
  }

  /* ------------------------------------------------------------------ */
  /* Keyboard                                                            */
  /* ------------------------------------------------------------------ */

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (isEditable(e.target)) return;
    // Never interfere with browser / OS shortcuts.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const code = e.code;
    if (GAME_CODES.has(code) || SCROLL_CODES.has(code)) e.preventDefault();
    if (e.repeat) return;
    this.state.anyPressed = true;
    if (!GAME_CODES.has(code)) return;
    this.keys.add(code);
    const s = this.state;
    if (code === 'KeyH') s.hornPressed = true;
    else if (code === 'Escape' || code === 'KeyP') s.pausePressed = true;
    else if (code === 'KeyC') s.cameraPressed = true;
    this.refreshDigital();
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    if (code === 'MetaLeft' || code === 'MetaRight') {
      // macOS swallows keyup events of keys released while Cmd is held.
      this.keys.clear();
    }
    if (!this.keys.delete(code)) return;
    if (GAME_CODES.has(code) && !isEditable(e.target)) e.preventDefault();
    this.refreshDigital();
  };

  private readonly onBlur = (): void => this.reset();

  private readonly onVisibility = (): void => {
    if (document.visibilityState !== 'visible') this.reset();
  };

  /* ------------------------------------------------------------------ */
  /* Pointer / touch                                                     */
  /* ------------------------------------------------------------------ */

  private readonly onWindowPointerDown = (e: PointerEvent): void => {
    this.state.anyPressed = true;
    // Hybrid devices (touch laptops) that did not report coarse pointer: enable on first touch.
    if (!this.overlay && e.pointerType === 'touch') {
      this.createTouchControls();
      this.setTouchControlsVisible(this.touchVisible);
    }
  };

  private onButtonDown(btn: TouchButton, e: PointerEvent): void {
    e.preventDefault();
    e.stopPropagation();
    this.state.anyPressed = true;
    // Release implicit touch capture so sliding the finger onto another button works.
    try {
      if (btn.el.hasPointerCapture?.(e.pointerId)) btn.el.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    this.assignPointer(e.pointerId, btn.id);
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (!this.pointerButton.has(e.pointerId)) return;
    const hit = this.hitTest(e.clientX, e.clientY, this.pointerButton.get(e.pointerId)!);
    if (hit) this.assignPointer(e.pointerId, hit);
    else this.releasePointer(e.pointerId);
  };

  private readonly onPointerEnd = (e: PointerEvent): void => {
    this.releasePointer(e.pointerId);
  };

  /** Button under (x, y) with a generous margin; the current button wins ties. */
  private hitTest(x: number, y: number, current: ButtonId): ButtonId | null {
    const margin = 18;
    let best: ButtonId | null = null;
    let bestDist = Infinity;
    for (const b of this.buttons.values()) {
      const r = b.el.getBoundingClientRect();
      if (r.width === 0) continue;
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const d = Math.hypot(dx, dy);
      if (d > margin) continue;
      const score = d - (b.id === current ? 0.5 : 0);
      if (score < bestDist) {
        bestDist = score;
        best = b.id;
      }
    }
    return best;
  }

  private assignPointer(pointerId: number, id: ButtonId): void {
    const prev = this.pointerButton.get(pointerId);
    if (prev === id) return;
    if (prev) this.buttons.get(prev)?.pointers.delete(pointerId);
    const btn = this.buttons.get(id);
    if (!btn) return;
    const wasHeld = btn.pointers.size > 0;
    btn.pointers.add(pointerId);
    this.pointerButton.set(pointerId, id);
    if (!wasHeld && id === 'horn') this.state.hornPressed = true;
    this.syncButtonClasses();
    this.refreshDigital();
  }

  private releasePointer(pointerId: number): void {
    const id = this.pointerButton.get(pointerId);
    if (!id) return;
    this.pointerButton.delete(pointerId);
    this.buttons.get(id)?.pointers.delete(pointerId);
    this.syncButtonClasses();
    this.refreshDigital();
  }

  private releaseTouches(): void {
    this.pointerButton.clear();
    for (const b of this.buttons.values()) b.pointers.clear();
    this.syncButtonClasses();
    this.refreshDigital();
  }

  private syncButtonClasses(): void {
    for (const b of this.buttons.values()) b.el.classList.toggle('dr-on', b.pointers.size > 0);
  }

  private createTouchControls(): void {
    if (this.overlay || typeof document === 'undefined') return;
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = STYLE;
      document.head.appendChild(style);
    }
    const overlay = document.createElement('div');
    overlay.className = 'dr-touch dr-hidden';
    overlay.addEventListener('contextmenu', (e) => e.preventDefault());

    const make = (id: ButtonId, cls: string, html: string): void => {
      const el = document.createElement('div');
      el.className = `dr-btn ${cls}`;
      el.innerHTML = html;
      el.setAttribute('aria-hidden', 'true');
      const btn: TouchButton = { id, el, pointers: new Set() };
      el.addEventListener('pointerdown', (e) => this.onButtonDown(btn, e));
      el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
      this.buttons.set(id, btn);
      overlay.appendChild(el);
    };
    // U+FE0E forces the text (non-emoji) presentation of the arrows on iOS / Android.
    make('left', 'dr-steer dr-left', '◀\uFE0E');
    make('right', 'dr-steer dr-right', '▶\uFE0E');
    make('gas', 'dr-gas', '<span>GAS</span><span class="dr-sub">▲\uFE0E</span>');
    make('brake', 'dr-brake', '<span>BRAKE</span>');
    make('nitro', 'dr-nitro', '<span>NITRO</span>');
    make(
      'horn',
      'dr-horn',
      '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="currentColor" aria-hidden="true"><path d="M3 10v4a1 1 0 0 0 1 1h2l5 4V5L6 9H4a1 1 0 0 0-1 1zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
    );

    this.touchRoot.appendChild(overlay);
    this.overlay = overlay;
    this.cleanups.push(() => overlay.remove());
  }

  private listen(target: EventTarget, type: string, fn: EventListener): void {
    target.addEventListener(type, fn, { passive: false });
    this.cleanups.push(() => target.removeEventListener(type, fn));
  }
}

function isEditable(t: EventTarget | null): boolean {
  if (!t || typeof (t as HTMLElement).tagName !== 'string') return false;
  const el = t as HTMLElement;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}
