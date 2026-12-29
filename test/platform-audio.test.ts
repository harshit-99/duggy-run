import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../src/core/contracts';
import { events } from '../src/core/events';
import { AudioManager } from '../src/audio/audio';
import { EngineSound } from '../src/audio/engine';
import { MusicPlayer } from '../src/audio/music';
import { Synth } from '../src/audio/synth';

/* ------------------------------------------------------------------ */
/* Strict WebAudio mock (throws where real browsers throw)             */
/* ------------------------------------------------------------------ */

const stats = { nodes: 0, started: 0 };

function finite(v: number, what: string): void {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`${what} must be finite, got ${v}`);
}

class MockParam {
  value: number;
  last: number;
  constructor(v = 0) {
    this.value = v;
    this.last = v;
  }
  private ev(v: number, t: number): this {
    finite(v, 'value');
    finite(t, 'time');
    if (t < 0) throw new RangeError('negative time');
    this.last = v;
    return this;
  }
  setValueAtTime(v: number, t: number): this {
    return this.ev(v, t);
  }
  linearRampToValueAtTime(v: number, t: number): this {
    return this.ev(v, t);
  }
  exponentialRampToValueAtTime(v: number, t: number): this {
    if (v === 0) throw new RangeError('exponential ramp to 0');
    return this.ev(v, t);
  }
  setTargetAtTime(v: number, t: number, tc: number): this {
    finite(tc, 'timeConstant');
    if (tc < 0) throw new RangeError('negative time constant');
    return this.ev(v, t);
  }
  cancelScheduledValues(t: number): this {
    finite(t, 'time');
    return this;
  }
}

class MockNode {
  outputs: Array<MockNode | MockParam> = [];
  constructor() {
    stats.nodes++;
  }
  connect<T extends MockNode | MockParam>(n: T): T {
    if (!(n instanceof MockNode) && !(n instanceof MockParam)) throw new TypeError('bad connect target');
    this.outputs.push(n);
    return n;
  }
  disconnect(): void {
    this.outputs = [];
  }
}

class MockScheduled extends MockNode {
  onended: (() => void) | null = null;
  started = false;
  start(when = 0): void {
    finite(when, 'start');
    if (this.started) throw new Error('InvalidStateError: start twice');
    this.started = true;
    stats.started++;
  }
  stop(when = 0): void {
    finite(when, 'stop');
    if (!this.started) throw new Error('InvalidStateError: stop before start');
  }
}

const OSC_TYPES = ['sine', 'square', 'sawtooth', 'triangle'];
class MockOsc extends MockScheduled {
  private _type = 'sine';
  frequency = new MockParam(440);
  detune = new MockParam(0);
  get type(): string {
    return this._type;
  }
  set type(t: string) {
    if (!OSC_TYPES.includes(t)) throw new Error(`bad oscillator type ${t}`);
    this._type = t;
  }
}

class MockBuffer {
  private data: Float32Array;
  constructor(
    public numberOfChannels: number,
    public length: number,
    public sampleRate: number,
  ) {
    if (length < 1) throw new Error('NotSupportedError: empty buffer');
    this.data = new Float32Array(length);
  }
  getChannelData(): Float32Array {
    return this.data;
  }
}

class MockBufferSource extends MockScheduled {
  buffer: MockBuffer | null = null;
  loop = false;
  playbackRate = new MockParam(1);
  start(when = 0, offset = 0): void {
    finite(offset, 'offset');
    super.start(when);
  }
}

const FILTER_TYPES = ['lowpass', 'highpass', 'bandpass', 'lowshelf', 'highshelf', 'peaking', 'notch', 'allpass'];
class MockFilter extends MockNode {
  private _type = 'lowpass';
  frequency = new MockParam(350);
  Q = new MockParam(1);
  gain = new MockParam(0);
  detune = new MockParam(0);
  get type(): string {
    return this._type;
  }
  set type(t: string) {
    if (!FILTER_TYPES.includes(t)) throw new Error(`bad filter type ${t}`);
    this._type = t;
  }
}

class MockGain extends MockNode {
  gain = new MockParam(1);
}

class MockCtx {
  currentTime = 0;
  sampleRate = 48000;
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  destination = new MockNode();
  createOscillator = () => new MockOsc();
  createGain = () => new MockGain();
  createBiquadFilter = () => new MockFilter();
  createBufferSource = () => new MockBufferSource();
  createBuffer = (c: number, l: number, sr: number) => new MockBuffer(c, l, sr);
  createStereoPanner = () => Object.assign(new MockNode(), { pan: new MockParam(0) });
  createWaveShaper = () => Object.assign(new MockNode(), { curve: null as Float32Array | null, oversample: 'none' });
  createDynamicsCompressor = () =>
    Object.assign(new MockNode(), {
      threshold: new MockParam(-24),
      knee: new MockParam(30),
      ratio: new MockParam(12),
      attack: new MockParam(0.003),
      release: new MockParam(0.25),
    });
  resume = vi.fn(async () => {
    if (this.state !== 'closed') this.state = 'running';
  });
  suspend = vi.fn(async () => {
    if (this.state !== 'closed') this.state = 'suspended';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });
}

const asCtx = (m: MockCtx): AudioContext => m as unknown as AudioContext;

const ALL_EVENTS: GameEvent[] = [
  { type: 'coin', value: 1 },
  { type: 'nitroPickup' },
  { type: 'nitroStart' },
  { type: 'crash', speed: 25 },
  { type: 'bounce', speed: 10 },
  { type: 'coneHit' },
  { type: 'bump' },
  { type: 'slip' },
  { type: 'jump' },
  { type: 'land', airtime: 0.8 },
  { type: 'nearMiss' },
  { type: 'horn' },
  { type: 'bark' },
  { type: 'dogTurn', dir: 'left' },
  { type: 'dogTurn', dir: 'right' },
  { type: 'dogTired' },
  { type: 'caught' },
  { type: 'escaped' },
  { type: 'uiClick' },
];

async function unlocked(): Promise<{ audio: AudioManager; ctx: MockCtx }> {
  const ctx = new MockCtx();
  const audio = new AudioManager({ createContext: () => asCtx(ctx) });
  audio.unlock();
  await Promise.resolve();
  return { audio, ctx };
}

afterEach(() => vi.useRealTimers());

describe('AudioManager without WebAudio (node)', () => {
  it('every call is a safe no-op', () => {
    const audio = new AudioManager();
    expect(() => {
      audio.unlock();
      audio.unlock();
      audio.setVolumes(0.3, 0.9);
      audio.setMuted(true);
      audio.setMuted(false);
      audio.setMusic('chase');
      audio.setMusic('off');
      audio.updateEngine(0.016, { active: true, speed: 10, topSpeed: 24, throttle: 1, nitro: true, airborne: false });
      for (const e of ALL_EVENTS) events.emit(e);
      audio.dispose();
      audio.dispose();
    }).not.toThrow();
    expect(audio.running).toBe(false);
  });

  it('a throwing context factory is tolerated', () => {
    const audio = new AudioManager({
      createContext: () => {
        throw new Error('no audio');
      },
      subscribe: false,
    });
    expect(() => audio.unlock()).not.toThrow();
    audio.dispose();
  });
});

describe('AudioManager with a (mock) AudioContext', () => {
  it('unlock creates the context lazily and resumes it, repeatedly safe', async () => {
    const ctx = new MockCtx();
    const factory = vi.fn(() => asCtx(ctx));
    const audio = new AudioManager({ createContext: factory, subscribe: false });
    expect(factory).not.toHaveBeenCalled();
    audio.unlock();
    audio.unlock();
    await Promise.resolve();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('running');
    expect(audio.running).toBe(true);
    audio.unlock();
    expect(ctx.resume).toHaveBeenCalledTimes(1); // not called again once running
    ctx.state = 'suspended'; // e.g. iOS interruption → next gesture revives it
    audio.unlock();
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    audio.dispose();
    expect(ctx.close).toHaveBeenCalled();
  });

  it('plays every SFX from the event bus without WebAudio errors', async () => {
    const { audio, ctx } = await unlocked();
    for (const e of ALL_EVENTS) {
      const before = stats.started;
      ctx.currentTime += 1; // step past the per-sfx rate limits
      events.emit(e);
      expect(stats.started, e.type).toBeGreaterThan(before);
    }
    audio.dispose();
    // after dispose the bus no longer reaches the manager
    const before = stats.started;
    events.emit({ type: 'horn' });
    expect(stats.started).toBe(before);
  });

  it('rate-limits spammy SFX and plays nothing while muted', async () => {
    const { audio, ctx } = await unlocked();
    ctx.currentTime = 5;
    let before = stats.started;
    events.emit({ type: 'bump' });
    const one = stats.started - before;
    events.emit({ type: 'bump' }); // same instant → skipped
    expect(stats.started - before).toBe(one);

    audio.setMuted(true);
    ctx.currentTime = 10;
    before = stats.started;
    events.emit({ type: 'coin', value: 1 });
    expect(stats.started).toBe(before);
    audio.dispose();
  });

  it('coin combo raises the pitch on quick successive pickups', async () => {
    const ctx = new MockCtx();
    ctx.state = 'running';
    const synth = new Synth(asCtx(ctx));
    const freqs: number[] = [];
    const orig = synth.tone.bind(synth);
    synth.tone = (v) => {
      freqs.push(v.freq);
      return orig(v);
    };
    const { SfxPlayer } = await import('../src/audio/sfx');
    const sfx = new SfxPlayer(synth, asCtx(ctx).destination);
    ctx.currentTime = 1;
    sfx.play({ type: 'coin', value: 1 });
    const first = freqs[0];
    ctx.currentTime = 1.2;
    sfx.play({ type: 'coin', value: 1 });
    const second = freqs[4];
    expect(second).toBeGreaterThan(first);
    ctx.currentTime = 5; // combo expired
    sfx.play({ type: 'coin', value: 1 });
    expect(freqs[8]).toBeCloseTo(first);
  });

  it('setVolumes / setMuted ramp the buses', async () => {
    const { audio } = await unlocked();
    const a = audio as unknown as { master: MockGain; sfxBus: MockGain; musicBus: MockGain };
    audio.setVolumes(0.25, 2);
    expect(a.sfxBus.gain.last).toBeCloseTo(0.25);
    expect(a.musicBus.gain.last).toBeGreaterThan(0);
    expect(a.musicBus.gain.last).toBeLessThanOrEqual(1);
    audio.setMuted(true);
    expect(a.master.gain.last).toBe(0);
    audio.setMuted(false);
    expect(a.master.gain.last).toBe(1);
    audio.dispose();
  });

  it('settings applied before unlock are kept', async () => {
    const ctx = new MockCtx();
    const audio = new AudioManager({ createContext: () => asCtx(ctx), subscribe: false });
    audio.setVolumes(0.1, 0.2);
    audio.setMuted(true);
    audio.unlock();
    const a = audio as unknown as { master: MockGain; sfxBus: MockGain };
    expect(a.master.gain.value).toBe(0);
    expect(a.sfxBus.gain.value).toBeCloseTo(0.1);
    audio.dispose();
  });
});

describe('music sequencer', () => {
  it('schedules a loop with lookahead while playing and stops after "off"', async () => {
    vi.useFakeTimers();
    const ctx = new MockCtx();
    ctx.state = 'running';
    const synth = new Synth(asCtx(ctx));
    const music = new MusicPlayer(synth, asCtx(ctx).destination);
    music.setMode('chase');
    const before = stats.started;
    // 2 seconds of music, ticking every 25 ms
    for (let i = 0; i < 80; i++) {
      ctx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
    const chaseNotes = stats.started - before;
    expect(chaseNotes).toBeGreaterThan(40);

    music.setMode('menu');
    const b2 = stats.started;
    for (let i = 0; i < 80; i++) {
      ctx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
    const menuNotes = stats.started - b2;
    expect(menuNotes).toBeGreaterThan(10);
    expect(menuNotes).toBeLessThan(chaseNotes); // lighter arrangement

    music.setMode('off');
    vi.advanceTimersByTime(1000);
    const b3 = stats.started;
    for (let i = 0; i < 40; i++) {
      ctx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
    expect(stats.started).toBe(b3);
    expect(vi.getTimerCount()).toBe(0);
    music.dispose();
  });

  it('a full 8-bar loop schedules cleanly in both modes', () => {
    vi.useFakeTimers();
    for (const mode of ['menu', 'chase'] as const) {
      const ctx = new MockCtx();
      ctx.state = 'running';
      const music = new MusicPlayer(new Synth(asCtx(ctx)), asCtx(ctx).destination);
      music.setMode(mode);
      expect(() => {
        for (let i = 0; i < 700; i++) {
          ctx.currentTime += 0.025;
          vi.advanceTimersByTime(25);
        }
      }).not.toThrow();
      music.dispose();
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('does not schedule while the context is suspended and resyncs after a stall', () => {
    vi.useFakeTimers();
    const ctx = new MockCtx();
    ctx.state = 'suspended';
    const music = new MusicPlayer(new Synth(asCtx(ctx)), asCtx(ctx).destination);
    music.setMode('menu');
    const before = stats.started;
    vi.advanceTimersByTime(500);
    expect(stats.started).toBe(before);
    ctx.state = 'running';
    ctx.currentTime = 100; // big jump (tab was in background)
    vi.advanceTimersByTime(25);
    // only the lookahead window gets scheduled, not 100 s of backlog
    expect(stats.started - before).toBeLessThan(40);
    music.dispose();
  });
});

describe('engine sound', () => {
  const params = (speed: number, over: Partial<Parameters<EngineSound['update']>[1]> = {}) => ({
    active: true,
    speed,
    topSpeed: 30,
    throttle: 1,
    nitro: false,
    airborne: false,
    ...over,
  });

  it('shifts through gears with rpm drops on upshift', () => {
    const ctx = new MockCtx();
    ctx.state = 'running';
    const engine = new EngineSound(new Synth(asCtx(ctx)), asCtx(ctx).destination);
    const rpms: number[] = [];
    const gears: number[] = [];
    for (let i = 0; i <= 600; i++) {
      ctx.currentTime += 1 / 60;
      engine.update(1 / 60, params((i / 600) * 30));
      rpms.push(engine.currentRpm);
      gears.push(engine.currentGear);
    }
    expect(gears[0]).toBe(0);
    expect(gears[gears.length - 1]).toBe(4);
    let drops = 0;
    for (let i = 1; i < gears.length; i++) {
      if (gears[i] > gears[i - 1]) {
        // rpm falls within ~0.3 s after an upshift
        const later = rpms[Math.min(rpms.length - 1, i + 18)];
        if (later < rpms[i - 1] - 0.1) drops++;
      }
    }
    expect(drops).toBeGreaterThanOrEqual(3);
    for (const r of rpms) expect(Number.isFinite(r)).toBe(true);
    engine.dispose();
    engine.dispose();
  });

  it('airborne flares the rpm; inactive goes silent; garbage input is tolerated', () => {
    const ctx = new MockCtx();
    ctx.state = 'running';
    const engine = new EngineSound(new Synth(asCtx(ctx)), asCtx(ctx).destination);
    const e = engine as unknown as { out: MockGain; nitroGain: MockGain };
    for (let i = 0; i < 60; i++) engine.update(1 / 60, params(12));
    const grounded = engine.currentRpm;
    for (let i = 0; i < 60; i++) engine.update(1 / 60, params(12, { airborne: true }));
    expect(engine.currentRpm).toBeGreaterThan(grounded + 0.1);
    for (let i = 0; i < 60; i++) engine.update(1 / 60, params(12, { nitro: true }));
    expect(e.nitroGain.gain.last).toBeGreaterThan(0.1);
    expect(e.out.gain.last).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) engine.update(1 / 60, params(12, { active: false }));
    expect(e.out.gain.last).toBe(0);
    expect(e.nitroGain.gain.last).toBeLessThan(0.01);
    expect(() =>
      engine.update(Number.NaN, { active: true, speed: Number.NaN, topSpeed: 0, throttle: Infinity, nitro: false, airborne: false }),
    ).not.toThrow();
    engine.dispose();
  });

  it('AudioManager creates the engine lazily only when active', async () => {
    const { audio } = await unlocked();
    const a = audio as unknown as { engine: EngineSound | null };
    audio.updateEngine(0.016, params(0, { active: false }));
    expect(a.engine).toBeNull();
    audio.updateEngine(0.016, params(5));
    expect(a.engine).not.toBeNull();
    audio.dispose();
  });
});
