/**
 * Poki SDK v2 wrapper (https://developers.poki.com/guide/sdk-html5).
 * The SDK <script> is added to index.html's <head> by the Poki build (vite.config.ts).
 *
 * Poki rules handled here so the game code stays portal-agnostic:
 * - gameLoadingFinished() once, before any gameplay event.
 * - gameplayStart() only after the player's first input, never twice in a row, never during ads.
 * - commercialBreak()/rewardedBreak() wrapped with gameplayStop; no internal ad timers.
 * - Works without the SDK (ad blockers, local files): ads resolve immediately, rewards are not granted.
 */
import type { GamePlatform } from './types';

interface PokiSdk {
  init(): Promise<void>;
  gameLoadingFinished(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  commercialBreak(onStart?: () => void): Promise<void>;
  rewardedBreak(onStart?: () => void): Promise<boolean>;
}

const INIT_TIMEOUT_MS = 6000;
const FIRST_INPUT_EVENTS = ['pointerdown', 'keydown', 'touchstart'] as const;

const hasWindow = (): boolean => typeof window !== 'undefined';

export class PokiPlatform implements GamePlatform {
  readonly adBreakOnPlay = true;
  readonly adBreakOnResume = true;

  private sdk: PokiSdk | null = null;
  private initPromise: Promise<void> | null = null;
  private loadingFinished = false;
  private hadInput = false;
  /** Gameplay state requested by the game. */
  private wantGameplay = false;
  /** Gameplay state last reported to the SDK. */
  private reportedGameplay = false;
  private breakActive = false;
  private readonly adStartListeners = new Set<() => void>();
  private readonly adEndListeners = new Set<() => void>();
  private readonly memoryStore = new Map<string, string>();

  constructor() {
    if (!hasWindow()) return;
    const onFirstInput = (): void => {
      this.hadInput = true;
      for (const e of FIRST_INPUT_EVENTS) window.removeEventListener(e, onFirstInput, true);
      this.syncGameplay();
    };
    for (const e of FIRST_INPUT_EVENTS) window.addEventListener(e, onFirstInput, { capture: true, passive: true });
  }

  init(): Promise<void> {
    this.initPromise ??= this.initSdk();
    return this.initPromise;
  }

  private async initSdk(): Promise<void> {
    const sdk = hasWindow() ? (window as unknown as { PokiSDK?: PokiSdk }).PokiSDK : undefined;
    if (!sdk) return;
    try {
      await Promise.race([sdk.init(), new Promise((resolve) => setTimeout(resolve, INIT_TIMEOUT_MS))]);
    } catch {
      // Poki: "Initialized, something went wrong, load your game anyway".
    }
    this.sdk = sdk;
  }

  loadingStart(): void {
    // Poki only tracks the end of loading.
  }

  loadingStop(): void {
    if (this.loadingFinished) return;
    this.loadingFinished = true;
    this.call((s) => s.gameLoadingFinished());
    this.syncGameplay();
  }

  gameplayStart(): void {
    this.wantGameplay = true;
    this.syncGameplay();
  }

  gameplayStop(): void {
    this.wantGameplay = false;
    this.syncGameplay();
  }

  happytime(): void {
    // Not part of the Poki SDK.
  }

  async midgameAd(): Promise<void> {
    await this.runBreak((s, onStart) => s.commercialBreak(onStart));
  }

  async rewardedAd(): Promise<boolean> {
    return (await this.runBreak((s, onStart) => s.rewardedBreak(onStart))) === true;
  }

  onAdStart(cb: () => void): () => void {
    this.adStartListeners.add(cb);
    return () => this.adStartListeners.delete(cb);
  }

  onAdEnd(cb: () => void): () => void {
    this.adEndListeners.add(cb);
    return () => this.adEndListeners.delete(cb);
  }

  onSettingsChange(): () => void {
    // Poki has no portal-level audio setting.
    return () => undefined;
  }

  isMuted(): boolean {
    return false;
  }

  getItem(key: string): string | null {
    try {
      const v = globalThis.localStorage?.getItem(key);
      if (v !== null && v !== undefined) return v;
    } catch {
      // Incognito / storage disabled: fall back to memory.
    }
    return this.memoryStore.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.memoryStore.set(key, value);
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      // Incognito / quota: memory copy keeps the session working.
    }
  }

  /** Report the requested gameplay state, respecting Poki's ordering rules. */
  private syncGameplay(): void {
    if (this.breakActive) return;
    const playing = this.wantGameplay && this.hadInput && this.loadingFinished;
    if (playing === this.reportedGameplay) return;
    this.reportedGameplay = playing;
    this.call((s) => (playing ? s.gameplayStart() : s.gameplayStop()));
  }

  private async runBreak<T>(show: (sdk: PokiSdk, onStart: () => void) => Promise<T>): Promise<T | undefined> {
    const sdk = this.sdk;
    if (!sdk || this.breakActive) return undefined;
    if (this.reportedGameplay) {
      this.reportedGameplay = false;
      this.call((s) => s.gameplayStop());
    }
    this.breakActive = true;
    let started = false;
    try {
      return await show(sdk, () => {
        started = true;
        for (const cb of this.adStartListeners) cb();
      });
    } catch {
      return undefined;
    } finally {
      this.breakActive = false;
      if (started) for (const cb of this.adEndListeners) cb();
      this.syncGameplay();
    }
  }

  private call(fn: (sdk: PokiSdk) => void): void {
    if (!this.sdk) return;
    try {
      fn(this.sdk);
    } catch {
      // The SDK must never break the game.
    }
  }
}

export const platform = new PokiPlatform();
