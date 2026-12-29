import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Input, STEER_RAMP_TIME } from '../src/input/Input';

/** Minimal DOM-less globals: window/document as plain EventTargets. */
let win: EventTarget & { matchMedia: (q: string) => { matches: boolean } };
let doc: EventTarget & { visibilityState: string };
let input: Input;

function key(type: 'keydown' | 'keyup', code: string, extra: Record<string, unknown> = {}): Event {
  const e = new Event(type, { cancelable: true });
  Object.assign(e, { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...extra });
  win.dispatchEvent(e);
  return e;
}

beforeEach(() => {
  win = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) });
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  input = new Input({} as HTMLElement);
});

afterEach(() => {
  input.dispose();
  vi.unstubAllGlobals();
});

describe('Input (keyboard)', () => {
  it('maps throttle / brake / handbrake / nitro and prevents page scrolling', () => {
    const e1 = key('keydown', 'ArrowUp');
    expect(input.state.throttle).toBe(1);
    expect(e1.defaultPrevented).toBe(true);
    const e2 = key('keydown', 'Space');
    expect(input.state.handbrake).toBe(true);
    expect(e2.defaultPrevented).toBe(true);
    key('keydown', 'KeyS');
    key('keydown', 'ShiftLeft');
    expect(input.state.brake).toBe(1);
    expect(input.state.nitro).toBe(true);
    expect(input.state.anyPressed).toBe(true);
    key('keyup', 'ArrowUp');
    key('keyup', 'Space');
    expect(input.state.throttle).toBe(0);
    expect(input.state.handbrake).toBe(false);
  });

  it('ramps digital steering to full lock and returns faster', () => {
    key('keydown', 'KeyD');
    input.update(STEER_RAMP_TIME / 2);
    expect(input.state.steer).toBeCloseTo(0.5, 5);
    input.update(STEER_RAMP_TIME);
    expect(input.state.steer).toBe(1);
    key('keyup', 'KeyD');
    input.update(STEER_RAMP_TIME / 2);
    expect(input.state.steer).toBe(0); // return is at least twice as fast
    key('keydown', 'ArrowLeft');
    input.update(1);
    expect(input.state.steer).toBe(-1);
  });

  it('opposite steering keys cancel', () => {
    key('keydown', 'KeyA');
    key('keydown', 'KeyD');
    input.update(0.5);
    expect(input.state.steer).toBe(0);
  });

  it('edge flags fire once and clear on endFrame; repeats are ignored', () => {
    key('keydown', 'KeyH');
    key('keydown', 'KeyC');
    key('keydown', 'Escape');
    expect(input.state.hornPressed).toBe(true);
    expect(input.state.cameraPressed).toBe(true);
    expect(input.state.pausePressed).toBe(true);
    input.update(1 / 60);
    input.endFrame();
    expect(input.state.hornPressed || input.state.cameraPressed || input.state.pausePressed).toBe(false);
    expect(input.state.anyPressed).toBe(false);
    key('keydown', 'KeyH', { repeat: true });
    expect(input.state.hornPressed).toBe(false);
    key('keyup', 'KeyP');
    key('keydown', 'KeyP');
    expect(input.state.pausePressed).toBe(true);
  });

  it('does not hijack browser shortcuts', () => {
    const e = key('keydown', 'KeyW', { ctrlKey: true });
    expect(e.defaultPrevented).toBe(false);
    expect(input.state.throttle).toBe(0);
    const m = key('keydown', 'KeyR', { metaKey: true });
    expect(m.defaultPrevented).toBe(false);
  });

  it('releases everything on blur and when the tab is hidden', () => {
    key('keydown', 'KeyW');
    key('keydown', 'KeyD');
    input.update(1);
    win.dispatchEvent(new Event('blur'));
    expect(input.state.throttle).toBe(0);
    expect(input.state.steer).toBe(0);
    input.update(1);
    expect(input.state.steer).toBe(0);

    key('keydown', 'KeyW');
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(input.state.throttle).toBe(0);
  });

  it('endFrame advances steering by wall-clock time when update() is not used', () => {
    key('keydown', 'KeyD');
    input.endFrame();
    expect(input.state.steer).toBeGreaterThan(0);
  });

  it('has no touch overlay on non-touch devices', () => {
    expect(input.isTouch).toBe(false);
    expect(() => input.setTouchControlsVisible(true)).not.toThrow();
  });
});
