import { midiToFreq, type Synth } from './synth';

export type MusicMode = 'menu' | 'chase' | 'off';

const STEPS_PER_BAR = 16;
const BARS = 8;
const LOOP_STEPS = STEPS_PER_BAR * BARS;
const BPM: Record<'menu' | 'chase', number> = { menu: 118, chase: 126 };
const LOOKAHEAD = 0.12; // seconds scheduled ahead
const TICK_MS = 25;

/** Chord per bar: bass root (MIDI) + triad (MIDI). I–V–vi–IV | I–V–IV–V in C major. */
const CHORDS: Array<{ root: number; triad: [number, number, number] }> = [
  { root: 36, triad: [60, 64, 67] }, // C
  { root: 43, triad: [59, 62, 67] }, // G
  { root: 45, triad: [57, 60, 64] }, // Am
  { root: 41, triad: [57, 60, 65] }, // F
  { root: 36, triad: [60, 64, 67] }, // C
  { root: 43, triad: [59, 62, 67] }, // G
  { root: 41, triad: [57, 60, 65] }, // F
  { root: 43, triad: [59, 62, 67] }, // G
];

/** Lead melody in C major pentatonic: per bar [step, midi, lengthInSteps]. */
const MELODY: Array<Array<[number, number, number]>> = [
  [[0, 76, 2], [2, 79, 2], [4, 81, 2], [6, 79, 2], [8, 76, 3], [11, 74, 1], [12, 72, 4]],
  [[0, 74, 2], [2, 76, 2], [4, 79, 4], [8, 74, 2], [10, 76, 2], [12, 74, 4]],
  [[0, 72, 2], [2, 76, 2], [4, 81, 3], [7, 79, 1], [8, 81, 2], [10, 84, 2], [12, 81, 4]],
  [[0, 79, 2], [2, 81, 2], [4, 79, 2], [6, 76, 2], [8, 74, 4], [12, 72, 2], [14, 74, 2]],
  [[0, 76, 2], [2, 79, 2], [4, 81, 2], [6, 84, 2], [8, 81, 2], [10, 79, 2], [12, 76, 4]],
  [[0, 74, 3], [3, 76, 1], [4, 79, 2], [6, 76, 2], [8, 74, 2], [10, 72, 2], [12, 74, 4]],
  [[0, 72, 2], [2, 74, 2], [4, 76, 2], [6, 79, 2], [8, 81, 4], [12, 79, 2], [14, 81, 2]],
  [[0, 79, 4], [4, 76, 2], [6, 74, 2], [8, 74, 6]],
];

/** Pentatonic neighbour above (for quick "kan" grace notes on long notes). */
const UPPER: Record<number, number> = { 72: 74, 74: 76, 76: 79, 79: 81, 81: 84, 84: 86 };

/** Bass patterns per bar: [step, semitone offset from root, length]. */
const BASS_CHASE: Array<[number, number, number]> = [
  [0, 0, 3],
  [3, 0, 1],
  [6, 12, 2],
  [8, 0, 2],
  [10, 7, 2],
  [12, 12, 1],
  [14, 7, 2],
];
const BASS_MENU: Array<[number, number, number]> = [
  [0, 0, 4],
  [6, 7, 2],
  [8, 0, 4],
  [14, 12, 2],
];

type TablaStroke = 'ge' | 'na' | 'ti' | 'ka';
/** Keherwa-ish tabla theka on 8th notes: dha ge na ti | na ka dhi na. */
const TABLA: Record<number, TablaStroke[]> = {
  0: ['ge', 'na'],
  2: ['ge'],
  4: ['na'],
  6: ['ti'],
  8: ['na'],
  10: ['ka'],
  12: ['ge', 'na'],
  14: ['na'],
};

const MELODY_BY_STEP = new Map<number, [number, number]>();
MELODY.forEach((bar, b) => bar.forEach(([st, m, len]) => MELODY_BY_STEP.set(b * STEPS_PER_BAR + st, [m, len])));

/** Procedural, upbeat loop with a lookahead scheduler (setInterval + AudioContext clock). */
export class MusicPlayer {
  private readonly s: Synth;
  /** Arrangement fader (mode fades). */
  private readonly mix: GainNode;
  private mode: MusicMode = 'off';
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private step = 0;
  private nextTime = 0;
  private lastLead = 0;
  /** When true, steps are skipped (not scheduled) to save CPU, e.g. while muted. */
  silent = false;

  constructor(synth: Synth, dest: AudioNode) {
    this.s = synth;
    this.mix = synth.ctx.createGain();
    this.mix.gain.value = 0;
    this.mix.connect(dest);
  }

  get currentMode(): MusicMode {
    return this.mode;
  }

  setMode(mode: MusicMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    const now = this.s.now;
    const g = this.mix.gain;
    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (mode === 'off') {
      g.cancelScheduledValues(now);
      g.setTargetAtTime(0, now, 0.15);
      this.stopTimer = setTimeout(() => {
        this.stopTimer = null;
        if (this.mode === 'off') this.stopScheduler();
      }, 900);
      return;
    }
    g.cancelScheduledValues(now);
    g.setTargetAtTime(mode === 'chase' ? 0.75 : 0.85, now, 0.08);
    // (re)start the loop from the top so each mode begins on the downbeat
    this.step = 0;
    this.nextTime = now + 0.06;
    if (this.timer === null) this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private stopScheduler(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** Schedule all steps falling inside the lookahead window. Public for tests. */
  tick(): void {
    if (this.mode === 'off' && this.timer === null) return;
    const ctx = this.s.ctx;
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (this.nextTime < now - 0.25) this.nextTime = now + 0.03; // resync after a stall
    const mode = this.mode === 'off' ? 'menu' : this.mode;
    const stepDur = 60 / BPM[mode] / 4;
    let guard = 64;
    while (this.nextTime < now + LOOKAHEAD && guard-- > 0) {
      if (!this.silent && this.mode !== 'off') this.scheduleStep(this.step, this.nextTime, mode, stepDur);
      this.nextTime += stepDur;
      this.step = (this.step + 1) % LOOP_STEPS;
    }
  }

  private scheduleStep(step: number, t: number, mode: 'menu' | 'chase', sd: number): void {
    const bar = Math.floor(step / STEPS_PER_BAR);
    const st = step % STEPS_PER_BAR;
    const chord = CHORDS[bar];
    const chase = mode === 'chase';

    // ---- drums ----
    if (chase) {
      if (st % 4 === 0) this.kick(t, 0.55);
      if (st === 4 || st === 12) this.clap(t, 0.22);
      if (st % 2 === 1) this.hat(t, 0.03, 0.035);
      if (st % 4 === 2) this.hat(t, 0.05, 0.12);
      if (bar === BARS - 1 && st >= 12) this.tabla('na', t, 0.12, 1 + (st - 12) * 0.06); // roll into the loop
    } else {
      if (st === 0 || st === 8) this.kick(t, 0.32);
      if (st % 2 === 0) this.hat(t, 0.022, 0.05);
    }
    const strokes = TABLA[st];
    if (strokes) for (const s of strokes) this.tabla(s, t, chase ? 0.09 : 0.14, 1);

    // ---- bass ----
    for (const [bs, off, len] of chase ? BASS_CHASE : BASS_MENU) {
      if (bs === st) this.bass(chord.root + off, t, len * sd, chase ? 0.15 : 0.11);
    }

    // ---- harmony ----
    if (chase) {
      if (st % 4 === 2) for (const m of chord.triad) this.stab(m, t, 0.03);
    } else if (bar < 4 && st % 2 === 0) {
      const arp = [chord.triad[0], chord.triad[1], chord.triad[2], chord.triad[0] + 12];
      this.pluck(arp[(st / 2) % 4] + (st >= 8 ? 12 : 0), t, 0.05);
    }

    // ---- lead ----
    const note = MELODY_BY_STEP.get(step);
    if (note && (chase || bar >= 4)) {
      const [m, len] = note;
      this.lead(m, t, len * sd, chase);
      this.lastLead = m;
    }
  }

  /* ------------------------------ instruments ------------------------------ */

  private kick(t: number, v: number): void {
    const dest = this.mix;
    this.s.tone({ type: 'sine', freq: 150, to: 45, glide: 0.12, t, peak: v, attack: 0.002, decay: 0.28, dest });
    this.s.noise({ t, peak: v * 0.15, attack: 0.001, decay: 0.015, filter: { type: 'lowpass', freq: 3000 }, dest });
  }

  private clap(t: number, v: number): void {
    const dest = this.mix;
    for (let i = 0; i < 3; i++) {
      this.s.noise({ t: t + i * 0.011, peak: v * (i === 2 ? 1 : 0.6), attack: 0.001, decay: i === 2 ? 0.16 : 0.012, filter: { type: 'bandpass', freq: 1500, q: 0.9 }, dest });
    }
    this.s.tone({ type: 'triangle', freq: 210, to: 160, t, peak: v * 0.35, decay: 0.06, dest });
  }

  private hat(t: number, v: number, dur: number): void {
    this.s.noise({ t, peak: v, attack: 0.001, decay: dur, filter: { type: 'highpass', freq: 7500 }, dest: this.mix });
  }

  private tabla(stroke: TablaStroke, t: number, v: number, pitch: number): void {
    const dest = this.mix;
    switch (stroke) {
      case 'ge': // bayan: low boom with the characteristic upward pitch bend
        this.s.tone({ type: 'sine', freq: 82 * pitch, to: 118 * pitch, glide: 0.18, t, peak: v * 1.3, attack: 0.004, decay: 0.32, dest });
        break;
      case 'na': // dayan: ringing harmonic tone tuned to C
        this.s.tone({ type: 'sine', freq: 523.25 * pitch, t, peak: v, attack: 0.002, decay: 0.2, dest });
        this.s.tone({ type: 'sine', freq: 1046.5 * pitch, t, peak: v * 0.35, attack: 0.002, decay: 0.12, dest });
        this.s.tone({ type: 'sine', freq: 1569.8 * pitch, t, peak: v * 0.15, attack: 0.002, decay: 0.07, dest });
        this.s.noise({ t, peak: v * 0.4, attack: 0.001, decay: 0.012, filter: { type: 'highpass', freq: 3000 }, dest });
        break;
      case 'ti':
        this.s.tone({ type: 'sine', freq: 784 * pitch, t, peak: v * 0.7, attack: 0.002, decay: 0.07, dest });
        this.s.noise({ t, peak: v * 0.3, attack: 0.001, decay: 0.01, filter: { type: 'highpass', freq: 4000 }, dest });
        break;
      case 'ka': // muted slap
        this.s.noise({ t, peak: v * 0.7, attack: 0.001, decay: 0.035, filter: { type: 'bandpass', freq: 1100, q: 1 }, dest });
        break;
    }
  }

  private bass(m: number, t: number, len: number, v: number): void {
    const f = midiToFreq(m);
    const dest = this.mix;
    const hold = Math.max(0.02, len * 0.75);
    this.s.tone({ type: 'sawtooth', freq: f, t, peak: v, attack: 0.005, hold, decay: 0.05, filter: { type: 'lowpass', freq: 1300, to: 420, q: 3 }, dest });
    this.s.tone({ type: 'sine', freq: f, t, peak: v * 0.9, attack: 0.005, hold, decay: 0.05, dest });
  }

  private stab(m: number, t: number, v: number): void {
    this.s.tone({ type: 'square', freq: midiToFreq(m), t, peak: v, attack: 0.003, decay: 0.12, filter: { type: 'lowpass', freq: 1800 }, dest: this.mix });
  }

  private pluck(m: number, t: number, v: number): void {
    const f = midiToFreq(m);
    this.s.tone({ type: 'triangle', freq: f, t, peak: v, attack: 0.003, decay: 0.22, dest: this.mix });
    this.s.tone({ type: 'sine', freq: f * 2, t, peak: v * 0.3, attack: 0.002, decay: 0.08, dest: this.mix });
  }

  private lead(m: number, t: number, len: number, chase: boolean): void {
    const f = midiToFreq(m);
    const dest = this.mix;
    const hold = Math.max(0.03, len * 0.8);
    // Indian-flavoured ornaments: slide (meend) from the previous note, or a quick grace note on long notes
    let from: number | undefined;
    if (len >= 0.4 && UPPER[m] !== undefined) from = midiToFreq(UPPER[m]);
    else if (this.lastLead && Math.abs(this.lastLead - m) <= 4 && this.lastLead !== m) from = midiToFreq(this.lastLead);
    const vibrato = len >= 0.3 ? { rate: 5.5, depth: f * 0.012, delay: 0.12 } : undefined;
    const common = { freq: f, from, slide: 0.035, t, attack: 0.012, hold, decay: 0.07, vibrato, dest };
    if (chase) {
      this.s.tone({ ...common, type: 'square', peak: 0.045, filter: { type: 'lowpass', freq: 2600, q: 1 } });
      this.s.tone({ ...common, type: 'triangle', peak: 0.1 });
    } else {
      this.s.tone({ ...common, type: 'triangle', peak: 0.09 });
      this.s.tone({ ...common, type: 'sine', freq: f * 2, from: from !== undefined ? from * 2 : undefined, peak: 0.025 });
    }
  }

  dispose(): void {
    this.stopScheduler();
    if (this.stopTimer !== null) clearTimeout(this.stopTimer);
    this.stopTimer = null;
    this.mode = 'off';
    try {
      this.mix.disconnect();
    } catch {
      /* ignore */
    }
  }
}
