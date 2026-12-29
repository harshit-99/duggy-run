import { disconnectAll, softClipCurve, type Synth } from './synth';

export interface EngineParams {
  active: boolean;
  /** Forward speed (m/s, may be negative). */
  speed: number;
  topSpeed: number;
  /** 0..1 */
  throttle: number;
  nitro: boolean;
  airborne: boolean;
}

/** Speed fractions (of top speed) where each fake gear begins. 5 gears. */
const GEARS = [0, 0.18, 0.36, 0.55, 0.75, 1.0];
const IDLE_RPM = 0.1;
const TC = 0.035; // param smoothing time constant (s)

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const damp = (cur: number, target: number, rate: number, dt: number): number =>
  cur + (target - cur) * (1 - Math.exp(-rate * dt));

/**
 * Motorbike engine: detuned saw + square + sub sine → soft clip → lowpass → AM "putt-putt"
 * → output, plus a filtered-noise nitro whoosh layer. RPM is faked from speed with gear shifts.
 */
export class EngineSound {
  private readonly s: Synth;
  private readonly osc1: OscillatorNode;
  private readonly osc2: OscillatorNode;
  private readonly sub: OscillatorNode;
  private readonly lfo: OscillatorNode;
  private readonly lfoDepth: GainNode;
  private readonly am: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly out: GainNode;
  private readonly nitroSrc: AudioBufferSourceNode;
  private readonly nitroFilter: BiquadFilterNode;
  private readonly nitroGain: GainNode;
  private readonly nodes: AudioNode[];

  private rpm = IDLE_RPM;
  private gear = 0;
  private shiftDip = 1;
  private nitroLevel = 0;
  private level = 0;
  private stopped = false;

  constructor(synth: Synth, dest: AudioNode) {
    this.s = synth;
    const ctx = synth.ctx;
    const t = ctx.currentTime;

    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'square';
    this.osc2.detune.setValueAtTime(14, t);
    this.sub = ctx.createOscillator();
    this.sub.type = 'sine';

    const g1 = ctx.createGain();
    g1.gain.value = 0.32;
    const g2 = ctx.createGain();
    g2.gain.value = 0.16;
    const g3 = ctx.createGain();
    g3.gain.value = 0.55;
    const mix = ctx.createGain();
    mix.gain.value = 0.9;

    const shaper = ctx.createWaveShaper();
    shaper.curve = softClipCurve(2.2);
    shaper.oversample = '2x';

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 2.5;
    this.filter.frequency.value = 400;

    this.am = ctx.createGain();
    this.am.gain.value = 0.6;
    this.lfo = ctx.createOscillator();
    this.lfo.type = 'triangle';
    this.lfo.frequency.value = 9;
    this.lfoDepth = ctx.createGain();
    this.lfoDepth.gain.value = 0.4;

    this.out = ctx.createGain();
    this.out.gain.value = 0;

    this.osc1.connect(g1);
    this.osc2.connect(g2);
    this.sub.connect(g3);
    g1.connect(mix);
    g2.connect(mix);
    g3.connect(mix);
    mix.connect(shaper);
    shaper.connect(this.filter);
    this.filter.connect(this.am);
    this.lfo.connect(this.lfoDepth);
    this.lfoDepth.connect(this.am.gain);
    this.am.connect(this.out);
    this.out.connect(dest);

    // nitro whoosh layer
    this.nitroSrc = ctx.createBufferSource();
    this.nitroSrc.buffer = synth.noiseBuffer;
    this.nitroSrc.loop = true;
    this.nitroFilter = ctx.createBiquadFilter();
    this.nitroFilter.type = 'bandpass';
    this.nitroFilter.Q.value = 0.9;
    this.nitroFilter.frequency.value = 1200;
    this.nitroGain = ctx.createGain();
    this.nitroGain.gain.value = 0;
    this.nitroSrc.connect(this.nitroFilter);
    this.nitroFilter.connect(this.nitroGain);
    this.nitroGain.connect(dest);

    this.nodes = [this.osc1, this.osc2, this.sub, g1, g2, g3, mix, shaper, this.filter, this.am, this.lfo, this.lfoDepth, this.out];
    this.nodes.push(this.nitroSrc, this.nitroFilter, this.nitroGain);

    this.applyPitch(t);
    for (const o of [this.osc1, this.osc2, this.sub, this.lfo]) o.start(t);
    this.nitroSrc.start(t);
  }

  update(dt: number, p: EngineParams): void {
    if (this.stopped) return;
    const ctx = this.s.ctx;
    const now = ctx.currentTime;
    dt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    const top = Math.max(1, Number.isFinite(p.topSpeed) ? p.topSpeed : 1);
    const speed = Math.abs(Number.isFinite(p.speed) ? p.speed : 0);
    const throttle = clamp(Number.isFinite(p.throttle) ? p.throttle : 0, 0, 1);
    const s = clamp(speed / top, 0, 1.8);

    // --- fake gearbox ---
    if (!p.airborne) {
      while (this.gear < GEARS.length - 2 && s > GEARS[this.gear + 1] + 0.01) {
        this.gear++;
        this.shiftDip = 0.5;
      }
      while (this.gear > 0 && s < GEARS[this.gear] - 0.05) this.gear--;
    }
    const lo = GEARS[this.gear];
    const hi = GEARS[this.gear + 1];
    const inGear = clamp((s - lo) / (hi - lo), 0, 1.25);
    let target = this.gear === 0 ? IDLE_RPM + inGear * 0.8 : 0.45 + inGear * 0.48;
    if (speed < 0.5) target = IDLE_RPM + throttle * 0.35; // revving on the spot
    target += throttle * 0.06;
    if (p.nitro) target += 0.06;
    if (p.airborne) target = throttle > 0.1 ? 1.05 : Math.max(this.rpm, 0.8); // free-spinning flare
    target = clamp(target, IDLE_RPM, 1.15);

    const rising = target > this.rpm;
    this.rpm = damp(this.rpm, target, rising ? (p.airborne ? 9 : 5) : 10, dt);
    this.shiftDip = damp(this.shiftDip, 1, 8, dt);

    const rpm = this.rpm;
    const active = p.active;
    const level = active ? (0.11 + 0.1 * throttle + 0.07 * rpm) * this.shiftDip : 0;
    this.level = damp(this.level, level, active ? 20 : 8, dt);
    const nitroTarget = active && p.nitro ? 1 : 0;
    this.nitroLevel = damp(this.nitroLevel, nitroTarget, nitroTarget ? 10 : 4, dt);

    this.applyPitch(now);
    const cutoff = 320 + rpm * 1100 + throttle * 1500 + (p.nitro ? 600 : 0);
    this.filter.frequency.setTargetAtTime(cutoff, now, TC);
    const depth = clamp(0.42 - rpm * 0.55, 0.05, 0.42);
    this.am.gain.setTargetAtTime(1 - depth, now, TC);
    this.lfoDepth.gain.setTargetAtTime(depth, now, TC);
    this.out.gain.setTargetAtTime(this.level < 0.002 ? 0 : this.level, now, TC);
    this.nitroGain.gain.setTargetAtTime(this.nitroLevel * 0.22, now, TC);
    this.nitroFilter.frequency.setTargetAtTime(900 + rpm * 1800, now, TC);
  }

  private applyPitch(now: number): void {
    const f = 42 + this.rpm * 165;
    this.osc1.frequency.setTargetAtTime(f, now, TC);
    this.osc2.frequency.setTargetAtTime(f * 1.006, now, TC);
    this.sub.frequency.setTargetAtTime(f * 0.5, now, TC);
    // firing-rate putt-putt: slow at idle, a growl at high rpm
    this.lfo.frequency.setTargetAtTime(7 + f * 0.17, now, TC);
  }

  /** Current fake gear (0-based) – exposed for tests / debugging. */
  get currentGear(): number {
    return this.gear;
  }

  get currentRpm(): number {
    return this.rpm;
  }

  dispose(): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.s.ctx.currentTime;
    for (const o of [this.osc1, this.osc2, this.sub, this.lfo, this.nitroSrc]) {
      try {
        o.stop(t + 0.01);
      } catch {
        /* already stopped */
      }
    }
    disconnectAll(this.nodes);
  }
}
