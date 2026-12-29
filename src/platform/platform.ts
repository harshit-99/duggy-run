/**
 * CrazyGames HTML5 SDK v3 wrapper.
 *
 * - Loads https://sdk.crazygames.com/crazygames-sdk-v3.js at runtime and calls `SDK.init()`.
 * - Never throws: offline, blocked, self-hosted or node (tests) → graceful fallback
 *   (localStorage / in-memory storage, no ads, rewarded ads resolve `true` for local testing).
 *
 * Environments: 'crazygames' | 'local' (SDK usable), 'disabled' (SDK loaded but not on a
 * CrazyGames domain – SDK calls would throw, so we don't make them), 'none' (no SDK).
 */

export type PlatformEnvironment = 'crazygames' | 'local' | 'disabled' | 'none';
export type AdKind = 'midgame' | 'rewarded';

export interface PlatformSettings {
  muteAudio: boolean;
}

/* ------------------------------------------------------------------ */
/* Minimal typing of the SDK surface we use                            */
/* (see https://sdk.crazygames.com/crazygames-sdk-v3.d.ts)             */
/* ------------------------------------------------------------------ */

export interface CrazyGamesSdkError {
  code: string;
  message: string;
}

export interface CrazyGamesAdCallbacks {
  adStarted: () => void;
  adFinished: () => void;
  adError: (error: CrazyGamesSdkError) => void;
}

export interface CrazyGamesGameSettings {
  muteAudio: boolean;
  disableChat?: boolean;
}

export type CrazyGamesSettingsListener = (settings: CrazyGamesGameSettings) => void;

export interface CrazyGamesSdk {
  init(): Promise<void>;
  /** 'crazygames' | 'local' | 'disabled' | 'uninitialized' */
  readonly environment: string;
  readonly ad: {
    requestAd(adType: AdKind, callbacks: CrazyGamesAdCallbacks): void;
    hasAdblock?(): Promise<boolean>;
  };
  readonly game: {
    readonly settings: CrazyGamesGameSettings;
    readonly isOfflineMode?: boolean;
    gameplayStart(): void;
    gameplayStop(): void;
    loadingStart(): void;
    loadingStop(): void;
    happytime(): void;
    addSettingsChangeListener(listener: CrazyGamesSettingsListener): void;
    removeSettingsChangeListener(listener: CrazyGamesSettingsListener): void;
    setGameContext?(context: Record<string, unknown> | null): void;
    clearGameContext?(): void;
    reportGameCompletedPercentage?(percentage: number): void;
  };
  readonly data?: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
}

interface CrazyGamesGlobal {
  SDK?: CrazyGamesSdk;
}

/** Key/value store shape shared by localStorage and the SDK data module. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PlatformOptions {
  /** Resolve the SDK object (default: inject the v3 script tag). Return null when unavailable. */
  loadSdk?: () => Promise<CrazyGamesSdk | null>;
  /** Fallback store (default: window.localStorage when accessible). */
  storage?: KeyValueStore | null;
  /** Monotonic-ish clock in ms (default: performance.now / Date.now). */
  now?: () => number;
  /** Max wait for `SDK.init()` (ms). Default: 8 s on CrazyGames/localhost, 3 s elsewhere. */
  initTimeoutMs?: number;
  /** Minimum time between midgame ads (ms). Default 3 min. */
  midgameIntervalMs?: number;
  /** Give up on an ad request that never started (ms). Default 15 s. */
  adStartTimeoutMs?: number;
  /** Give up on an ad that started but never finished (ms). Default 3 min. */
  adMaxDurationMs?: number;
}

export const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
const SCRIPT_TIMEOUT_MS = 3000;

type Listener<T> = (v: T) => void;

const hasWindow = (): boolean => typeof window !== 'undefined' && typeof document !== 'undefined';

function readGlobalSdk(): CrazyGamesSdk | null {
  if (!hasWindow()) return null;
  const cg = (window as unknown as { CrazyGames?: CrazyGamesGlobal }).CrazyGames;
  return cg?.SDK ?? null;
}

/** Inject the SDK <script> (once) and resolve with the SDK object, or null on failure / timeout. */
function injectSdkScript(timeoutMs = SCRIPT_TIMEOUT_MS): Promise<CrazyGamesSdk | null> {
  if (!hasWindow()) return Promise.resolve(null);
  const existing = readGlobalSdk();
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve) => {
    let done = false;
    const finish = (sdk: CrazyGamesSdk | null): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(sdk);
    };
    const timer = setTimeout(() => finish(readGlobalSdk()), timeoutMs);
    try {
      const script = document.createElement('script');
      script.src = SDK_URL;
      script.async = true;
      script.onload = () => finish(readGlobalSdk());
      script.onerror = () => finish(null);
      (document.head || document.documentElement).appendChild(script);
    } catch {
      finish(null);
    }
  });
}

/** Hosts where waiting for the full SDK init is worthwhile (CrazyGames origins incl. apps, localhost). */
function isTrustedHost(): boolean {
  if (!hasWindow()) return false;
  try {
    const loc = window.location;
    const host = loc.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return true;
    if (host === 'crazygames.com' || host.endsWith('.crazygames.com')) return true;
    if (/[?&]useLocalSdk=true/.test(loc.search)) return true;
    const ancestors = loc.ancestorOrigins;
    if (ancestors) {
      for (let i = 0; i < ancestors.length; i++) if (ancestors[i].includes('crazygames.')) return true;
    }
    if (document.referrer.includes('crazygames.')) return true;
  } catch {
    /* cross-origin access etc. */
  }
  return false;
}

function defaultLocalStorage(): KeyValueStore | null {
  if (!hasWindow()) return null;
  try {
    const ls = window.localStorage;
    const probe = '__duggyrun_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return null;
  }
}

const defaultNow = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();

function errorCode(e: unknown): string {
  if (e && typeof e === 'object' && 'code' in e) {
    const c = (e as { code: unknown }).code;
    if (typeof c === 'string') return c;
  }
  return 'other';
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<{ ok: true; value: T } | { ok: false }> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ ok: false }), ms);
    p.then(
      (value) => {
        clearTimeout(t);
        resolve({ ok: true, value });
      },
      () => {
        clearTimeout(t);
        resolve({ ok: false });
      },
    );
  });
}

export class Platform {
  /** Current SDK environment. 'none' until init() finished (or when the SDK is unavailable). */
  environment: PlatformEnvironment = 'none';

  private readonly opts: PlatformOptions;
  private readonly now: () => number;
  private sdk: CrazyGamesSdk | null = null;
  /** SDK data module, only when adopted during init (never switched mid-session). */
  private dataStore: KeyValueStore | null = null;
  private fallbackStore: KeyValueStore | null | undefined;
  private readonly memory = new Map<string, string>();
  private initPromise: Promise<void> | null = null;

  private wantLoading = false;
  private sdkLoading = false;
  private wantGameplay = false;
  private sdkGameplay = false;

  private adBusy = false;
  private adPlayingNow = false;
  private lastMidgameAt = -Infinity;
  private adsDisabledBySdk = false;

  private muted = false;
  private readonly adStartListeners = new Set<() => void>();
  private readonly adEndListeners = new Set<() => void>();
  private readonly settingsListeners = new Set<Listener<PlatformSettings>>();
  private readonly onSdkSettings: CrazyGamesSettingsListener = (s) => {
    this.muted = !!s?.muteAudio;
    this.emitSettings();
  };

  constructor(opts: PlatformOptions = {}) {
    this.opts = opts;
    this.now = opts.now ?? defaultNow;
    if (opts.storage !== undefined) this.fallbackStore = opts.storage;
  }

  /** True when SDK calls are live ('crazygames' or 'local'). */
  get sdkActive(): boolean {
    return this.sdk !== null;
  }

  /** True while a video ad is playing (between adStarted and adFinished/adError). */
  get adPlaying(): boolean {
    return this.adPlayingNow;
  }

  /** False after the SDK reported 'adsDisabled' (e.g. Basic Launch) – hide rewarded buttons then. */
  get adsAvailable(): boolean {
    return !this.adsDisabledBySdk;
  }

  /** Load + initialise the SDK. Idempotent, never rejects. */
  init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.doInit().catch(() => {
        this.sdk = null;
        this.dataStore = null;
        if (this.environment !== 'disabled') this.environment = 'none';
      });
    }
    return this.initPromise;
  }

  private async doInit(): Promise<void> {
    const loader = this.opts.loadSdk ?? (() => injectSdkScript());
    let sdk: CrazyGamesSdk | null = null;
    try {
      sdk = await loader();
    } catch {
      sdk = null;
    }
    if (!sdk) {
      this.environment = 'none';
      return;
    }

    const env = (): string => {
      try {
        return String(sdk!.environment);
      } catch {
        return 'disabled';
      }
    };

    const usable = (e: string): e is 'crazygames' | 'local' => e === 'crazygames' || e === 'local';
    let initPromise: Promise<void>;
    if (usable(env())) {
      initPromise = Promise.resolve(); // already initialised by someone else
    } else {
      try {
        initPromise = Promise.resolve(sdk.init());
      } catch {
        this.environment = 'disabled';
        return;
      }
    }

    // Keep the worst case well inside CrazyGames' "plays within 20 s" rule; a late init still switches over.
    const timeout = this.opts.initTimeoutMs ?? (isTrustedHost() ? 8000 : 3000);
    const res = await withTimeout(initPromise, timeout);
    const e = env();
    if (res.ok && usable(e)) {
      this.adopt(sdk, e, true);
      return;
    }
    this.environment = 'disabled';
    if (!res.ok) {
      // Unknown host & slow init: adopt late for ads/events, but keep the storage we already use.
      initPromise.then(
        () => {
          const late = env();
          if (usable(late) && !this.sdk) this.adopt(sdk!, late, false);
        },
        () => undefined,
      );
    }
  }

  private adopt(sdk: CrazyGamesSdk, env: 'crazygames' | 'local', useData: boolean): void {
    this.sdk = sdk;
    this.environment = env;
    if (useData && sdk.data) this.dataStore = sdk.data;
    try {
      this.muted = !!sdk.game.settings?.muteAudio;
    } catch {
      this.muted = false;
    }
    this.safe(() => sdk.game.addSettingsChangeListener(this.onSdkSettings));
    this.syncLoading();
    this.syncGameplay();
    this.emitSettings();
  }

  private safe(fn: () => void): void {
    try {
      fn();
    } catch {
      /* SDK call failed – ignore, the game must keep running */
    }
  }

  /* ------------------------------ game events ------------------------------ */

  loadingStart(): void {
    this.wantLoading = true;
    this.syncLoading();
  }

  loadingStop(): void {
    this.wantLoading = false;
    this.syncLoading();
  }

  gameplayStart(): void {
    this.wantGameplay = true;
    this.syncGameplay();
  }

  gameplayStop(): void {
    this.wantGameplay = false;
    this.syncGameplay();
  }

  /** Whether gameplay is currently reported as running. */
  get gameplayActive(): boolean {
    return this.wantGameplay;
  }

  /** Celebrate a special achievement (use sparingly – not for every level). */
  happytime(): void {
    const sdk = this.sdk;
    if (sdk) this.safe(() => sdk.game.happytime());
  }

  /** Attach context (e.g. { level: 12, bike: 'thunder' }) to user feedback reports; null clears it. */
  setGameContext(context: Record<string, string | number | boolean> | null): void {
    const sdk = this.sdk;
    if (!sdk) return;
    this.safe(() => {
      if (context === null) sdk.game.clearGameContext?.();
      else sdk.game.setGameContext?.(context);
    });
  }

  /** Report game completion progress 0..100 (e.g. highest level / milestone level). */
  reportCompletion(percentage: number): void {
    const sdk = this.sdk;
    if (!sdk || !Number.isFinite(percentage)) return;
    const p = Math.round(Math.min(100, Math.max(0, percentage)));
    this.safe(() => sdk.game.reportGameCompletedPercentage?.(p));
  }

  private syncLoading(): void {
    const sdk = this.sdk;
    if (!sdk || this.wantLoading === this.sdkLoading) return;
    this.sdkLoading = this.wantLoading;
    this.safe(() => (this.sdkLoading ? sdk.game.loadingStart() : sdk.game.loadingStop()));
  }

  private syncGameplay(): void {
    const sdk = this.sdk;
    if (!sdk || this.wantGameplay === this.sdkGameplay) return;
    this.sdkGameplay = this.wantGameplay;
    this.safe(() => (this.sdkGameplay ? sdk.game.gameplayStart() : sdk.game.gameplayStop()));
  }

  /* --------------------------------- ads ---------------------------------- */

  /** Called when a video ad actually starts playing → pause the game + mute audio. */
  onAdStart(cb: () => void): () => void {
    this.adStartListeners.add(cb);
    return () => this.adStartListeners.delete(cb);
  }

  /** Called when a started ad finished or failed → resume + unmute. Always paired with onAdStart. */
  onAdEnd(cb: () => void): () => void {
    this.adEndListeners.add(cb);
    return () => this.adEndListeners.delete(cb);
  }

  /** Midgame (interstitial) ad at a natural break. Resolves when done / skipped / failed. */
  async midgameAd(): Promise<void> {
    if (!this.sdk) return;
    const interval = this.opts.midgameIntervalMs ?? 180_000;
    if (this.now() - this.lastMidgameAt < interval) return;
    await this.requestAd('midgame');
  }

  /** Rewarded ad. Resolves true when the reward should be granted. Without SDK: true (local testing). */
  rewardedAd(): Promise<boolean> {
    if (!this.sdk) return Promise.resolve(true);
    return this.requestAd('rewarded');
  }

  private requestAd(kind: AdKind): Promise<boolean> {
    const sdk = this.sdk;
    if (!sdk || this.adBusy) return Promise.resolve(false);
    this.adBusy = true;
    return new Promise<boolean>((resolve) => {
      let settled = false;
      let started = false;
      let ended = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const clearTimer = (): void => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
      };
      const end = (): void => {
        if (!started || ended) return;
        ended = true;
        this.adPlayingNow = false;
        this.emitAll(this.adEndListeners);
      };
      const settle = (granted: boolean): void => {
        clearTimer();
        end();
        if (settled) return;
        settled = true;
        this.adBusy = false;
        resolve(granted);
      };

      const callbacks: CrazyGamesAdCallbacks = {
        adStarted: () => {
          if (started || settled) return;
          started = true;
          this.adPlayingNow = true;
          if (kind === 'midgame') this.lastMidgameAt = this.now();
          clearTimer();
          timer = setTimeout(() => settle(false), this.opts.adMaxDurationMs ?? 180_000);
          this.emitAll(this.adStartListeners);
        },
        adFinished: () => settle(true),
        adError: (err) => {
          if (errorCode(err) === 'adsDisabled') this.adsDisabledBySdk = true;
          settle(false);
        },
      };

      timer = setTimeout(() => {
        if (!started) settle(false);
      }, this.opts.adStartTimeoutMs ?? 15_000);

      try {
        sdk.ad.requestAd(kind, callbacks);
      } catch (e) {
        callbacks.adError({ code: errorCode(e), message: 'requestAd threw' });
      }
    });
  }

  /** Whether an adblocker was detected (false without SDK). */
  async hasAdblock(): Promise<boolean> {
    const sdk = this.sdk;
    if (!sdk?.ad.hasAdblock) return false;
    try {
      return !!(await sdk.ad.hasAdblock());
    } catch {
      return false;
    }
  }

  /* ------------------------------- settings ------------------------------- */

  /** SDK "muteAudio" setting – takes priority over in-game volume settings. */
  isMuted(): boolean {
    return this.muted;
  }

  /** Notified when SDK settings change (and once after init). Returns an unsubscribe fn. */
  onSettingsChange(cb: (settings: PlatformSettings) => void): () => void {
    this.settingsListeners.add(cb);
    return () => this.settingsListeners.delete(cb);
  }

  private emitSettings(): void {
    const s: PlatformSettings = { muteAudio: this.muted };
    for (const cb of [...this.settingsListeners]) {
      try {
        cb(s);
      } catch (e) {
        console.error(e);
      }
    }
  }

  private emitAll(set: Set<() => void>): void {
    for (const cb of [...set]) {
      try {
        cb();
      } catch (e) {
        console.error(e);
      }
    }
  }

  /* -------------------------------- storage ------------------------------- */

  private fallback(): KeyValueStore | null {
    if (this.fallbackStore === undefined) this.fallbackStore = defaultLocalStorage();
    return this.fallbackStore;
  }

  private dataFailed(e: unknown): void {
    // dataModuleDisabled (Progress Save toggle off) → use local storage for the rest of the session.
    if (errorCode(e) === 'dataModuleDisabled') this.dataStore = null;
  }

  /** Read a value: SDK data module (synchronous, preloaded by init) when available, else localStorage. */
  getItem(key: string): string | null {
    if (this.dataStore) {
      try {
        const v = this.dataStore.getItem(key);
        return typeof v === 'string' ? v : null;
      } catch (e) {
        this.dataFailed(e);
      }
    }
    const fb = this.fallback();
    if (fb) {
      try {
        const v = fb.getItem(key);
        if (typeof v === 'string') return v;
      } catch {
        /* privacy mode */
      }
    }
    return this.memory.get(key) ?? null;
  }

  /** Write a value (SDK data module debounces cloud saves itself). */
  setItem(key: string, value: string): void {
    this.memory.set(key, value);
    if (this.dataStore) {
      try {
        this.dataStore.setItem(key, value);
        return;
      } catch (e) {
        this.dataFailed(e);
      }
    }
    const fb = this.fallback();
    if (fb) {
      try {
        fb.setItem(key, value);
      } catch {
        /* quota / privacy mode – memory copy keeps the session consistent */
      }
    }
  }

  removeItem(key: string): void {
    this.memory.delete(key);
    if (this.dataStore) {
      try {
        this.dataStore.removeItem(key);
        return;
      } catch (e) {
        this.dataFailed(e);
      }
    }
    const fb = this.fallback();
    if (fb) {
      try {
        fb.removeItem(key);
      } catch {
        /* ignore */
      }
    }
  }
}

export const platform = new Platform();
