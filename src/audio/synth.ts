/** Low-level WebAudio voice helpers shared by SFX, engine and music. */

export const midiToFreq = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

const MIN_GAIN = 0.0001;

export interface FilterSpec {
  type: BiquadFilterType;
  freq: number;
  /** Optional exponential sweep target (Hz) reached at the end of the voice. */
  to?: number;
  q?: number;
}

export interface VoiceBase {
  /** Start time (AudioContext seconds). */
  t: number;
  /** Peak gain. */
  peak: number;
  /** Attack seconds (default 0.005). */
  attack?: number;
  /** Decay (or release when `hold` is set) seconds. */
  decay: number;
  /** When set: hold at peak for this many seconds, then linear release over `decay`. */
  hold?: number;
  filter?: FilterSpec;
  /** -1..1 stereo position. */
  pan?: number;
  /** Optional end pan for sweeps. */
  panTo?: number;
  dest?: AudioNode;
}

export interface ToneSpec extends VoiceBase {
  type?: OscillatorType;
  freq: number;
  /** Exponential pitch sweep target (Hz). */
  to?: number;
  /** Seconds for the pitch sweep (default: whole voice). */
  glide?: number;
  /** Start pitch for a quick slide INTO `freq` (meend / grace note). */
  from?: number;
  slide?: number;
  detune?: number;
  vibrato?: { rate: number; depth: number; delay?: number };
}

export interface NoiseSpec extends VoiceBase {
  /** Playback rate of the noise buffer (lower = darker). */
  rate?: number;
}

/** Thin wrapper owning the context, the shared noise buffer and the default destination. */
export class Synth {
  readonly ctx: AudioContext;
  readonly noiseBuffer: AudioBuffer;
  private readonly canPan: boolean;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.noiseBuffer = createNoiseBuffer(ctx, 2);
    this.canPan = typeof ctx.createStereoPanner === 'function';
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  /** Apply envelope to a gain param; returns the end time. */
  envelope(p: AudioParam, v: VoiceBase): number {
    const a = Math.max(0.001, v.attack ?? 0.005);
    const peak = Math.max(MIN_GAIN * 2, v.peak);
    const t = v.t;
    if (v.hold !== undefined) {
      const r = Math.max(0.005, v.decay);
      const h = Math.max(0, v.hold);
      p.setValueAtTime(0, t);
      p.linearRampToValueAtTime(peak, t + a);
      p.setValueAtTime(peak, t + a + h);
      p.linearRampToValueAtTime(0, t + a + h + r);
      return t + a + h + r;
    }
    const d = Math.max(0.005, v.decay);
    p.setValueAtTime(MIN_GAIN, t);
    p.exponentialRampToValueAtTime(peak, t + a);
    p.exponentialRampToValueAtTime(MIN_GAIN, t + a + d);
    return t + a + d;
  }

  /** Optional filter → gain → (panner) → dest chain. Returns [input node, nodes to disconnect]. */
  private chain(v: VoiceBase, end: number, gain: GainNode): { input: AudioNode; nodes: AudioNode[] } {
    const ctx = this.ctx;
    const nodes: AudioNode[] = [gain];
    let input: AudioNode = gain;
    if (v.filter) {
      const f = ctx.createBiquadFilter();
      f.type = v.filter.type;
      f.frequency.setValueAtTime(v.filter.freq, v.t);
      if (v.filter.to !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(10, v.filter.to), end);
      if (v.filter.q !== undefined) f.Q.setValueAtTime(v.filter.q, v.t);
      f.connect(gain);
      nodes.push(f);
      input = f;
    }
    const dest = v.dest ?? ctx.destination;
    if (v.pan !== undefined && this.canPan) {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(clampPan(v.pan), v.t);
      if (v.panTo !== undefined) p.pan.linearRampToValueAtTime(clampPan(v.panTo), end);
      gain.connect(p);
      p.connect(dest);
      nodes.push(p);
    } else {
      gain.connect(dest);
    }
    return { input, nodes };
  }

  tone(v: ToneSpec): number {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = v.type ?? 'sine';
    const g = ctx.createGain();
    const end = this.envelope(g.gain, v);
    const f0 = Math.max(1, v.freq);
    if (v.from !== undefined) {
      osc.frequency.setValueAtTime(Math.max(1, v.from), v.t);
      osc.frequency.exponentialRampToValueAtTime(f0, v.t + (v.slide ?? 0.04));
    } else {
      osc.frequency.setValueAtTime(f0, v.t);
    }
    if (v.to !== undefined) {
      const startSweep = v.from !== undefined ? v.t + (v.slide ?? 0.04) : v.t;
      if (v.from !== undefined) osc.frequency.setValueAtTime(f0, startSweep);
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, v.to), Math.max(startSweep + 0.005, v.t + (v.glide ?? end - v.t)));
    }
    if (v.detune) osc.detune.setValueAtTime(v.detune, v.t);
    const { input, nodes } = this.chain(v, end, g);
    osc.connect(input);
    nodes.push(osc);
    const stopAt = end + 0.03;
    if (v.vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.setValueAtTime(v.vibrato.rate, v.t);
      const vd = v.vibrato.delay ?? 0;
      depth.gain.setValueAtTime(0, v.t);
      depth.gain.linearRampToValueAtTime(v.vibrato.depth, v.t + vd + 0.05);
      lfo.connect(depth);
      depth.connect(osc.frequency);
      lfo.start(v.t);
      lfo.stop(stopAt);
      nodes.push(lfo, depth);
    }
    osc.onended = () => disconnectAll(nodes);
    osc.start(v.t);
    osc.stop(stopAt);
    return end;
  }

  noise(v: NoiseSpec): number {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    if (v.rate !== undefined) src.playbackRate.setValueAtTime(v.rate, v.t);
    const g = ctx.createGain();
    const end = this.envelope(g.gain, v);
    const { input, nodes } = this.chain(v, end, g);
    src.connect(input);
    nodes.push(src);
    src.onended = () => disconnectAll(nodes);
    src.start(v.t, Math.random() * 1.5);
    src.stop(end + 0.03);
    return end;
  }
}

function clampPan(p: number): number {
  return Math.max(-1, Math.min(1, p));
}

export function disconnectAll(nodes: AudioNode[]): void {
  for (const n of nodes) {
    try {
      n.disconnect();
    } catch {
      /* already disconnected */
    }
  }
}

export function createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

/** Soft-clip (tanh) curve for WaveShaperNode. */
export function softClipCurve(drive: number, n = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(n);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / norm;
  }
  return curve;
}
