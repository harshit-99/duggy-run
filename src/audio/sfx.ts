import type { GameEvent, TurnDir } from '../core/contracts';
import { midiToFreq, type Synth } from './synth';

/** Minimum seconds between two plays of the same SFX (prevents spam stacking). */
const MIN_GAP: Partial<Record<GameEvent['type'], number>> = {
  coin: 0.03,
  bump: 0.08,
  bounce: 0.08,
  coneHit: 0.05,
  slip: 0.35,
  nearMiss: 0.15,
  bark: 0.12,
  horn: 0.3,
  dogTurn: 0.2,
  dogTired: 0.8,
  land: 0.1,
  jump: 0.1,
  crash: 0.25,
  uiClick: 0.03,
};

/** Per-SFX mix level (balanced from offline renders so key cues cut through engine + music). */
const LEVEL: Record<GameEvent['type'], number> = {
  coin: 1.3,
  nitroPickup: 1,
  nitroStart: 1.6,
  crash: 1,
  bounce: 1.1,
  coneHit: 1.3,
  bump: 1,
  slip: 1.5,
  jump: 1.5,
  land: 1,
  nearMiss: 1.6,
  horn: 0.8,
  bark: 2.2,
  dogTurn: 1.2,
  dogTired: 1.9,
  caught: 0.85,
  escaped: 0.9,
  uiClick: 1.2,
};

/** Pentatonic climb (semitones) for coin combos. */
const COIN_COMBO = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** All one-shot sound effects, synthesised on demand. */
export class SfxPlayer {
  private readonly s: Synth;
  private readonly out: AudioNode;
  private readonly last = new Map<string, number>();
  private readonly buses = new Map<string, GainNode>();
  /** Level bus of the SFX currently being built. */
  private dest: AudioNode;
  private coinCombo = 0;
  private lastCoin = -10;

  constructor(synth: Synth, out: AudioNode) {
    this.s = synth;
    this.out = out;
    this.dest = out;
  }

  private busFor(type: GameEvent['type']): AudioNode {
    let g = this.buses.get(type);
    if (!g) {
      g = this.s.ctx.createGain();
      g.gain.value = LEVEL[type] ?? 1;
      g.connect(this.out);
      this.buses.set(type, g);
    }
    return g;
  }

  play(e: GameEvent): void {
    const now = this.s.now;
    const gap = MIN_GAP[e.type] ?? 0;
    const prev = this.last.get(e.type);
    if (prev !== undefined && now - prev < gap) return;
    this.last.set(e.type, now);
    this.dest = this.busFor(e.type);
    const t = now + 0.005;
    switch (e.type) {
      case 'coin':
        return this.coin(t);
      case 'nitroPickup':
        return this.nitroPickup(t);
      case 'nitroStart':
        return this.nitroStart(t);
      case 'crash':
        return this.crash(t, e.speed);
      case 'bounce':
        return this.bounce(t, e.speed);
      case 'coneHit':
        return this.coneHit(t);
      case 'bump':
        return this.bump(t);
      case 'slip':
        return this.slip(t);
      case 'jump':
        return this.jump(t);
      case 'land':
        return this.land(t, e.airtime);
      case 'nearMiss':
        return this.nearMiss(t);
      case 'horn':
        return this.horn(t);
      case 'bark':
        return this.bark(t);
      case 'dogTurn':
        return this.dogTurn(t, e.dir);
      case 'dogTired':
        return this.dogTired(t);
      case 'caught':
        return this.caught(t);
      case 'escaped':
        return this.escaped(t);
      case 'uiClick':
        return this.uiClick(t);
    }
  }

  private coin(t: number): void {
    this.coinCombo = t - this.lastCoin < 0.7 ? Math.min(this.coinCombo + 1, COIN_COMBO.length - 1) : 0;
    this.lastCoin = t;
    const k = Math.pow(2, COIN_COMBO[this.coinCombo] / 12);
    const dest = this.dest;
    const n1 = 987.77 * k; // B5
    const n2 = 1318.5 * k; // E6
    this.s.tone({ type: 'square', freq: n1, t, peak: 0.05, decay: 0.06, dest });
    this.s.tone({ type: 'triangle', freq: n1, t, peak: 0.12, decay: 0.06, dest });
    this.s.tone({ type: 'square', freq: n2, t: t + 0.06, peak: 0.05, decay: 0.2, dest });
    this.s.tone({ type: 'triangle', freq: n2, t: t + 0.06, peak: 0.13, decay: 0.22, dest });
  }

  private nitroPickup(t: number): void {
    const dest = this.dest;
    [72, 76, 79, 84, 88, 91].forEach((m, i) => {
      const f = midiToFreq(m);
      this.s.tone({ type: 'triangle', freq: f, t: t + i * 0.045, peak: 0.12, decay: 0.14, dest });
      this.s.tone({ type: 'sine', freq: f * 2, t: t + i * 0.045, peak: 0.04, decay: 0.1, dest });
    });
    this.s.noise({ t: t + 0.2, peak: 0.05, attack: 0.02, decay: 0.3, filter: { type: 'highpass', freq: 6000 }, dest });
  }

  private nitroStart(t: number): void {
    const dest = this.dest;
    this.s.noise({ t, peak: 0.32, attack: 0.06, decay: 0.55, filter: { type: 'bandpass', freq: 300, to: 2800, q: 1.2 }, dest });
    this.s.tone({ type: 'sawtooth', freq: 90, to: 220, t, peak: 0.08, attack: 0.05, decay: 0.45, filter: { type: 'lowpass', freq: 600 }, dest });
  }

  private crash(t: number, speed: number): void {
    const v = clamp(0.5 + (speed || 0) / 40, 0.5, 1);
    const dest = this.dest;
    this.s.noise({ t, peak: 0.5 * v, attack: 0.003, decay: 0.6, filter: { type: 'lowpass', freq: 3500, to: 250 }, dest });
    this.s.tone({ type: 'sine', freq: 140, to: 38, t, peak: 0.75 * v, attack: 0.004, decay: 0.35, dest });
    // metallic clang: inharmonic partials
    [523, 1187, 1693, 2411, 3170].forEach((f, i) => {
      const r = 0.97 + Math.random() * 0.06;
      this.s.tone({ type: i === 0 ? 'square' : 'sine', freq: f * r, t: t + 0.01, peak: (i === 0 ? 0.04 : 0.06) * v, decay: 0.45 + i * 0.07, dest });
    });
    // debris clatter
    this.s.noise({ t: t + 0.13, peak: 0.18 * v, attack: 0.002, decay: 0.12, filter: { type: 'bandpass', freq: 1800, q: 2 }, dest });
    this.s.noise({ t: t + 0.24, peak: 0.1 * v, attack: 0.002, decay: 0.1, filter: { type: 'bandpass', freq: 2600, q: 2 }, dest });
  }

  private bounce(t: number, speed: number): void {
    const v = clamp(0.4 + (speed || 0) / 30, 0.4, 1);
    const dest = this.dest;
    this.s.tone({ type: 'sine', freq: 115, to: 55, t, peak: 0.5 * v, attack: 0.003, decay: 0.16, dest });
    this.s.noise({ t, peak: 0.2 * v, attack: 0.002, decay: 0.08, filter: { type: 'lowpass', freq: 700 }, dest });
  }

  private coneHit(t: number): void {
    const dest = this.dest;
    this.s.tone({ type: 'triangle', freq: 540, to: 380, t, peak: 0.25, attack: 0.002, decay: 0.07, dest });
    this.s.noise({ t, peak: 0.18, attack: 0.001, decay: 0.04, filter: { type: 'bandpass', freq: 1800, q: 2 }, dest });
    this.s.tone({ type: 'triangle', freq: 430, to: 310, t: t + 0.07, peak: 0.11, attack: 0.002, decay: 0.05, dest });
  }

  private bump(t: number): void {
    const dest = this.dest;
    this.s.tone({ type: 'sine', freq: 85, to: 42, t, peak: 0.55, attack: 0.004, decay: 0.2, dest });
    this.s.noise({ t, peak: 0.18, attack: 0.002, decay: 0.1, filter: { type: 'lowpass', freq: 320 }, dest });
  }

  private slip(t: number): void {
    const dest = this.dest;
    this.s.tone({
      type: 'sawtooth',
      freq: 1850,
      to: 1450,
      t,
      peak: 0.06,
      attack: 0.03,
      hold: 0.3,
      decay: 0.15,
      filter: { type: 'bandpass', freq: 2000, q: 5 },
      vibrato: { rate: 13, depth: 70 },
      dest,
    });
    this.s.noise({ t, peak: 0.05, attack: 0.03, hold: 0.3, decay: 0.15, filter: { type: 'bandpass', freq: 3000, q: 3 }, dest });
  }

  private jump(t: number): void {
    const dest = this.dest;
    this.s.noise({ t, peak: 0.2, attack: 0.04, decay: 0.32, filter: { type: 'bandpass', freq: 400, to: 1900, q: 1.5 }, dest });
    this.s.tone({ type: 'sine', freq: 220, to: 560, t, peak: 0.1, attack: 0.02, decay: 0.25, dest });
  }

  private land(t: number, airtime: number): void {
    const v = clamp(0.35 + (airtime || 0) * 0.5, 0.35, 1);
    const dest = this.dest;
    this.s.tone({ type: 'sine', freq: 105, to: 40, t, peak: 0.6 * v, attack: 0.003, decay: 0.25, dest });
    this.s.noise({ t, peak: 0.25 * v, attack: 0.002, decay: 0.12, filter: { type: 'lowpass', freq: 500 }, dest });
    this.s.tone({ type: 'triangle', freq: 300, to: 180, t: t + 0.02, peak: 0.05 * v, decay: 0.1, dest });
  }

  private nearMiss(t: number): void {
    const dest = this.dest;
    const side = Math.random() < 0.5 ? -1 : 1;
    this.s.noise({ t, peak: 0.28, attack: 0.18, decay: 0.24, filter: { type: 'bandpass', freq: 2400, to: 550, q: 1.4 }, pan: -0.8 * side, panTo: 0.8 * side, dest });
    this.s.tone({ type: 'sine', freq: 900, to: 420, t, peak: 0.05, attack: 0.16, decay: 0.24, pan: -0.6 * side, panTo: 0.6 * side, dest });
  }

  private horn(t: number): void {
    const dest = this.dest;
    const honk = (start: number, dur: number, k: number): void => {
      for (const [f, p] of [
        [370, 0.07],
        [466, 0.06],
      ] as const) {
        this.s.tone({ type: 'square', freq: f * k, t: start, peak: p, attack: 0.01, hold: dur, decay: 0.04, filter: { type: 'lowpass', freq: 1900, q: 1.5 }, dest });
      }
      this.s.tone({ type: 'sawtooth', freq: 185 * k, t: start, peak: 0.03, attack: 0.01, hold: dur, decay: 0.04, filter: { type: 'lowpass', freq: 900 }, dest });
    };
    honk(t, 0.12, 1); // "pom"
    honk(t + 0.21, 0.17, 0.985); // "pom"
  }

  private bark(t: number): void {
    const dest = this.dest;
    const r = 0.88 + Math.random() * 0.24;
    // "w" bite + breathy formant body
    this.s.noise({ t, peak: 0.12, attack: 0.004, decay: 0.05, filter: { type: 'bandpass', freq: 2300 * r, q: 4 }, dest });
    this.s.noise({ t, peak: 0.3, attack: 0.008, decay: 0.13, filter: { type: 'bandpass', freq: 950 * r, to: 600 * r, q: 2.5 }, dest });
    // voiced "oof" sweep
    this.s.tone({ type: 'sawtooth', freq: 440 * r, to: 220 * r, t, peak: 0.2, attack: 0.01, decay: 0.14, filter: { type: 'bandpass', freq: 900 * r, to: 500 * r, q: 1.2 }, dest });
    this.s.tone({ type: 'sine', freq: 560 * r, to: 260 * r, t, peak: 0.14, attack: 0.008, decay: 0.13, dest });
  }

  private dogTurn(t: number, dir: TurnDir): void {
    const dest = this.dest;
    const pan = dir === 'left' ? -0.6 : dir === 'right' ? 0.6 : 0;
    this.s.tone({ type: 'sine', freq: 1046.5, to: 1568, t, peak: 0.12, decay: 0.07, pan, dest });
    this.s.tone({ type: 'sine', freq: 1568, t: t + 0.09, peak: 0.1, decay: 0.06, pan, dest });
  }

  private dogTired(t: number): void {
    const dest = this.dest;
    for (let i = 0; i < 4; i++) {
      const st = t + i * 0.2;
      const out = i % 2 === 0; // out-breath "hah" lower, in-breath "heh" higher
      const f = out ? 1250 : 1700;
      this.s.noise({ t: st, peak: out ? 0.2 : 0.12, attack: 0.03, decay: 0.12, filter: { type: 'bandpass', freq: f, to: f * 0.85, q: 1.3 }, dest });
      this.s.tone({ type: 'sawtooth', freq: out ? 190 : 230, t: st, peak: 0.025, attack: 0.03, decay: 0.1, filter: { type: 'bandpass', freq: f * 0.9, q: 3 }, dest });
    }
  }

  private caught(t: number): void {
    const dest = this.dest;
    [72, 76, 79, 84].forEach((m, i) => {
      const f = midiToFreq(m);
      this.s.tone({ type: 'square', freq: f, t: t + i * 0.1, peak: 0.05, decay: 0.12, dest });
      this.s.tone({ type: 'triangle', freq: f, t: t + i * 0.1, peak: 0.13, decay: 0.14, dest });
    });
    const tc = t + 0.42;
    [72, 76, 79, 84].forEach((m) => {
      const f = midiToFreq(m);
      this.s.tone({ type: 'triangle', freq: f, t: tc, peak: 0.08, attack: 0.01, hold: 0.45, decay: 0.3, vibrato: { rate: 6, depth: f * 0.008, delay: 0.15 }, dest });
      this.s.tone({ type: 'square', freq: f, t: tc, peak: 0.025, attack: 0.01, hold: 0.45, decay: 0.3, filter: { type: 'lowpass', freq: 2500 }, dest });
    });
    this.s.tone({ type: 'sine', freq: 130, to: 45, t: tc, peak: 0.4, decay: 0.25, dest });
    this.s.noise({ t: tc, peak: 0.06, attack: 0.02, decay: 0.7, filter: { type: 'highpass', freq: 7000 }, dest });
  }

  private escaped(t: number): void {
    const dest = this.dest;
    const notes: Array<[number, number]> = [
      [67, 0.3],
      [66, 0.3],
      [65, 0.3],
      [64, 0.95],
    ];
    let st = t;
    notes.forEach(([m, dur], i) => {
      const f = midiToFreq(m - 12);
      const last = i === notes.length - 1;
      this.s.tone({
        type: 'sawtooth',
        freq: f,
        to: last ? f * 0.94 : undefined,
        t: st,
        peak: 0.16,
        attack: 0.03,
        hold: dur - 0.08,
        decay: 0.06,
        filter: { type: 'lowpass', freq: 1500, to: 350, q: 4 },
        vibrato: last ? { rate: 5.5, depth: f * 0.03, delay: 0.2 } : undefined,
        dest,
      });
      st += dur;
    });
  }

  private uiClick(t: number): void {
    const dest = this.dest;
    this.s.tone({ type: 'sine', freq: 720, to: 360, t, peak: 0.16, attack: 0.002, decay: 0.05, dest });
    this.s.tone({ type: 'triangle', freq: 1500, t, peak: 0.035, attack: 0.001, decay: 0.02, dest });
  }
}
