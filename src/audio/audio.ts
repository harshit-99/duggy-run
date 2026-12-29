import type { GameEvent } from '../core/contracts';
import { events } from '../core/events';
import { EngineSound, type EngineParams } from './engine';
import { MusicPlayer, type MusicMode } from './music';
import { SfxPlayer } from './sfx';
import { Synth } from './synth';

export type { EngineParams } from './engine';
export type { MusicMode } from './music';

export interface AudioManagerOptions {
  /** Context factory (default: window.AudioContext / webkitAudioContext). Return null when unavailable. */
  createContext?: () => AudioContext | null;
  /** Unlock/resume on any user gesture via document listeners (default true in browsers). */
  autoUnlock?: boolean;
  /** Suspend while the page is hidden (default true in browsers). */
  suspendWhenHidden?: boolean;
  /** Subscribe to the global GameEvent bus (default true). */
  subscribe?: boolean;
}

type AudioContextCtor = new (opts?: AudioContextOptions) => AudioContext;

function defaultCreateContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: 'interactive' });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Overall music level relative to the music volume setting (keeps music under the SFX). */
const MUSIC_LEVEL = 0.55;
/** Engine is continuous, so it sits under the SFX and music. */
const ENGINE_LEVEL = 0.3;
// Browsers grant audio permission on pointerup/touchend for touch (not pointerdown/touchstart).
const GESTURES = ['pointerup', 'touchend', 'keydown', 'click'] as const;

/**
 * Fully synthesised game audio: engine, SFX (auto-played from the GameEvent bus) and music.
 * Every method is a safe no-op when WebAudio is unavailable (node tests, old browsers).
 */
export class AudioManager {
  private readonly opts: AudioManagerOptions;
  private ctx: AudioContext | null = null;
  private failed = false;
  private disposed = false;

  private synth: Synth | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private sfx: SfxPlayer | null = null;
  private music: MusicPlayer | null = null;
  private engine: EngineSound | null = null;

  private sfxVolume = 0.8;
  private musicVolume = 0.5;
  private muted = false;
  private musicMode: MusicMode = 'off';
  private hiddenSuspended = false;

  private readonly unsubscribe: (() => void) | null;
  private readonly onGesture = (): void => {
    // Creating the AudioContext before a real user activation logs an autoplay warning.
    const ua = typeof navigator !== 'undefined' ? (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation : undefined;
    if (ua && !ua.hasBeenActive) return;
    this.unlock();
  };
  private readonly onVisibility = (): void => this.handleVisibility();

  constructor(opts: AudioManagerOptions = {}) {
    this.opts = opts;
    this.unsubscribe = opts.subscribe === false ? null : events.on((e) => this.play(e));
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      if (opts.autoUnlock !== false) {
        for (const g of GESTURES) window.addEventListener(g, this.onGesture, { capture: true, passive: true });
      }
      if (opts.suspendWhenHidden !== false && typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.onVisibility);
      }
    }
  }

  /** True once an AudioContext exists and is running. */
  get running(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Create (lazily) and resume the AudioContext. Call from a user gesture; safe to call repeatedly. */
  unlock(): void {
    if (this.disposed) return;
    if (!this.ctx && !this.failed) this.createGraph();
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.hiddenSuspended && typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (ctx.state !== 'running' && ctx.state !== 'closed') {
      try {
        void ctx.resume().catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
  }

  private createGraph(): void {
    let ctx: AudioContext | null = null;
    try {
      ctx = (this.opts.createContext ?? defaultCreateContext)();
    } catch {
      ctx = null;
    }
    if (!ctx) {
      this.failed = true;
      return;
    }
    try {
      this.ctx = ctx;
      const synth = new Synth(ctx);
      this.synth = synth;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 8;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      comp.connect(ctx.destination);

      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(comp);

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = this.sfxVolume;
      this.sfxBus.connect(this.master);

      this.engineBus = ctx.createGain();
      this.engineBus.gain.value = ENGINE_LEVEL;
      this.engineBus.connect(this.sfxBus);

      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = this.musicVolume * MUSIC_LEVEL;
      this.musicBus.connect(this.master);

      this.sfx = new SfxPlayer(synth, this.sfxBus);
      this.music = new MusicPlayer(synth, this.musicBus);
      this.music.silent = this.muted;
      if (this.musicMode !== 'off') this.music.setMode(this.musicMode);

      this.primeIOS(ctx);
    } catch (e) {
      console.warn('[audio] WebAudio init failed', e);
      this.teardown();
      this.failed = true;
    }
  }

  /** Old iOS needs a sound started inside the gesture to fully unlock. */
  private primeIOS(ctx: AudioContext): void {
    try {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      /* ignore */
    }
  }

  private handleVisibility(): void {
    const ctx = this.ctx;
    if (!ctx || typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      if (ctx.state === 'running') {
        this.hiddenSuspended = true;
        ctx.suspend().catch(() => undefined);
      }
    } else if (this.hiddenSuspended) {
      this.hiddenSuspended = false;
      this.unlock();
    }
  }

  /** 0..1 volumes (from settings). */
  setVolumes(sfx: number, music: number): void {
    this.sfxVolume = clamp01(sfx);
    this.musicVolume = clamp01(music);
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || !this.musicBus) return;
    const now = ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(this.sfxVolume, now, 0.05);
    this.musicBus.gain.setTargetAtTime(this.musicVolume * MUSIC_LEVEL, now, 0.05);
  }

  /** Mute everything with a smooth ramp (SDK muteAudio setting, video ads). */
  setMuted(muted: boolean): void {
    this.muted = !!muted;
    if (this.music) this.music.silent = this.muted;
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(this.muted ? 0 : 1, now, this.muted ? 0.04 : 0.15);
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setMusic(mode: MusicMode): void {
    this.musicMode = mode;
    this.music?.setMode(mode);
  }

  /** Call every frame while a bike exists; `active: false` fades the engine out. */
  updateEngine(dt: number, p: EngineParams): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.synth || !this.engineBus) return;
    if (!this.engine) {
      if (!p.active) return;
      try {
        this.engine = new EngineSound(this.synth, this.engineBus);
      } catch (e) {
        console.warn('[audio] engine init failed', e);
        return;
      }
    }
    try {
      this.engine.update(dt, p);
    } catch {
      /* never break the game loop */
    }
  }

  /** Play the SFX for a game event (called automatically for events on the bus). */
  play(e: GameEvent): void {
    if (this.muted || !this.sfx || !this.ctx || this.ctx.state !== 'running') return;
    try {
      this.sfx.play(e);
    } catch {
      /* ignore audio errors */
    }
  }

  private teardown(): void {
    try {
      this.engine?.dispose();
      this.music?.dispose();
    } catch {
      /* ignore */
    }
    this.engine = null;
    this.music = null;
    this.sfx = null;
    this.synth = null;
    this.master = this.sfxBus = this.musicBus = this.engineBus = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') {
      try {
        void ctx.close().catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribe?.();
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      for (const g of GESTURES) window.removeEventListener(g, this.onGesture, { capture: true });
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    }
    this.teardown();
  }
}
