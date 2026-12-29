import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Platform,
  platform as singleton,
  type CrazyGamesAdCallbacks,
  type CrazyGamesSdk,
  type CrazyGamesSettingsListener,
  type KeyValueStore,
} from '../src/platform/platform';

class MemStore implements KeyValueStore {
  map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

interface FakeSdk extends CrazyGamesSdk {
  calls: string[];
  lastAd: { type: string; cb: CrazyGamesAdCallbacks } | null;
  settingsListeners: CrazyGamesSettingsListener[];
  store: MemStore;
  env: string;
  settingsObj: { muteAudio: boolean };
  dataThrows: string | null;
}

function fakeSdk(opts: { env?: string; initDelay?: number; muted?: boolean } = {}): FakeSdk {
  const calls: string[] = [];
  const store = new MemStore();
  const sdk: FakeSdk = {
    calls,
    lastAd: null,
    settingsListeners: [],
    store,
    env: 'uninitialized',
    settingsObj: { muteAudio: !!opts.muted },
    dataThrows: null,
    get environment() {
      return sdk.env;
    },
    init: () =>
      new Promise<void>((resolve) => {
        calls.push('init');
        setTimeout(() => {
          sdk.env = opts.env ?? 'crazygames';
          resolve();
        }, opts.initDelay ?? 0);
      }),
    ad: {
      requestAd: (type, cb) => {
        calls.push(`ad:${type}`);
        sdk.lastAd = { type, cb };
      },
    },
    game: {
      get settings() {
        return sdk.settingsObj;
      },
      gameplayStart: () => calls.push('gameplayStart'),
      gameplayStop: () => calls.push('gameplayStop'),
      loadingStart: () => calls.push('loadingStart'),
      loadingStop: () => calls.push('loadingStop'),
      happytime: () => calls.push('happytime'),
      addSettingsChangeListener: (l) => sdk.settingsListeners.push(l),
      removeSettingsChangeListener: () => undefined,
      setGameContext: (c) => calls.push(`context:${JSON.stringify(c)}`),
      clearGameContext: () => calls.push('clearContext'),
      reportGameCompletedPercentage: (p) => calls.push(`complete:${p}`),
    },
    data: {
      getItem: (k) => {
        if (sdk.dataThrows) throw { code: sdk.dataThrows, message: 'nope' };
        return store.getItem(k);
      },
      setItem: (k, v) => {
        if (sdk.dataThrows) throw { code: sdk.dataThrows, message: 'nope' };
        store.setItem(k, v);
      },
      removeItem: (k) => store.removeItem(k),
    },
  };
  return sdk;
}

describe('platform without SDK (node / offline)', () => {
  it('singleton init never throws and falls back to environment none', async () => {
    await expect(singleton.init()).resolves.toBeUndefined();
    expect(singleton.environment).toBe('none');
    expect(singleton.sdkActive).toBe(false);
  });

  it('loader failures / null SDK → none, everything still works', async () => {
    const fallback = new MemStore();
    for (const loadSdk of [() => Promise.resolve(null), () => Promise.reject(new Error('offline'))]) {
      const p = new Platform({ loadSdk, storage: fallback });
      await p.init();
      expect(p.environment).toBe('none');
      expect(() => {
        p.loadingStart();
        p.loadingStop();
        p.gameplayStart();
        p.gameplayStart();
        p.gameplayStop();
        p.happytime();
        p.setGameContext({ level: 3 });
        p.reportCompletion(40);
      }).not.toThrow();
      await expect(p.midgameAd()).resolves.toBeUndefined();
      await expect(p.rewardedAd()).resolves.toBe(true);
      expect(p.isMuted()).toBe(false);
      await expect(p.hasAdblock()).resolves.toBe(false);
    }
  });

  it('storage falls back to the given store, then memory', () => {
    const fb = new MemStore();
    const p = new Platform({ loadSdk: () => Promise.resolve(null), storage: fb });
    p.setItem('k', 'v');
    expect(fb.getItem('k')).toBe('v');
    expect(p.getItem('k')).toBe('v');
    p.removeItem('k');
    expect(p.getItem('k')).toBeNull();

    const throwing: KeyValueStore = {
      getItem: () => {
        throw new Error('privacy mode');
      },
      setItem: () => {
        throw new Error('privacy mode');
      },
      removeItem: () => {
        throw new Error('privacy mode');
      },
    };
    const q = new Platform({ loadSdk: () => Promise.resolve(null), storage: throwing });
    expect(() => q.setItem('a', '1')).not.toThrow();
    expect(q.getItem('a')).toBe('1'); // memory copy
    const r = new Platform({ loadSdk: () => Promise.resolve(null), storage: null });
    r.setItem('b', '2');
    expect(r.getItem('b')).toBe('2');
    expect(r.getItem('missing')).toBeNull();
  });

  it('init is idempotent', async () => {
    const loadSdk = vi.fn(() => Promise.resolve(null));
    const p = new Platform({ loadSdk });
    await Promise.all([p.init(), p.init()]);
    await p.init();
    expect(loadSdk).toHaveBeenCalledTimes(1);
  });
});

describe('platform with the CrazyGames SDK', () => {
  let sdk: FakeSdk;
  let p: Platform;
  let clock = 0;

  beforeEach(async () => {
    clock = 0;
    sdk = fakeSdk();
    p = new Platform({ loadSdk: () => Promise.resolve(sdk), storage: new MemStore(), now: () => clock });
    await p.init();
  });

  it('initialises and reports the environment', () => {
    expect(sdk.calls).toContain('init');
    expect(p.environment).toBe('crazygames');
    expect(p.sdkActive).toBe(true);
  });

  it('does not double-call gameplay / loading events', () => {
    p.loadingStart();
    p.loadingStart();
    p.loadingStop();
    p.loadingStop();
    p.gameplayStart();
    p.gameplayStart();
    p.gameplayStop();
    p.gameplayStop();
    p.gameplayStart();
    expect(sdk.calls.filter((c) => c !== 'init')).toEqual([
      'loadingStart',
      'loadingStop',
      'gameplayStart',
      'gameplayStop',
      'gameplayStart',
    ]);
    expect(p.gameplayActive).toBe(true);
  });

  it('forwards happytime, game context and completion', () => {
    p.happytime();
    p.setGameContext({ level: 12 });
    p.setGameContext(null);
    p.reportCompletion(150);
    expect(sdk.calls).toEqual(expect.arrayContaining(['happytime', 'context:{"level":12}', 'clearContext', 'complete:100']));
  });

  it('midgame ad: onAdStart/onAdEnd fire around the ad and resolve after adFinished', async () => {
    const start = vi.fn();
    const end = vi.fn();
    p.onAdStart(start);
    p.onAdEnd(end);
    const done = p.midgameAd();
    expect(sdk.lastAd?.type).toBe('midgame');
    expect(start).not.toHaveBeenCalled(); // only mute when the ad actually starts
    sdk.lastAd!.cb.adStarted();
    expect(start).toHaveBeenCalledTimes(1);
    expect(p.adPlaying).toBe(true);
    sdk.lastAd!.cb.adFinished();
    await done;
    expect(end).toHaveBeenCalledTimes(1);
    expect(p.adPlaying).toBe(false);
  });

  it('midgame ads are rate limited to one per ~3 minutes', async () => {
    const first = p.midgameAd();
    sdk.lastAd!.cb.adStarted();
    sdk.lastAd!.cb.adFinished();
    await first;
    const count = (): number => sdk.calls.filter((c) => c === 'ad:midgame').length;
    expect(count()).toBe(1);
    clock = 60_000;
    await p.midgameAd(); // skipped, resolves immediately
    expect(count()).toBe(1);
    clock = 181_000;
    const third = p.midgameAd();
    expect(count()).toBe(2);
    sdk.lastAd!.cb.adError({ code: 'unfilled', message: 'No ad available' });
    await third;
  });

  it('unfilled midgame ad does not count towards the rate limit and never calls onAdEnd', async () => {
    const end = vi.fn();
    p.onAdEnd(end);
    const a = p.midgameAd();
    sdk.lastAd!.cb.adError({ code: 'adCooldown', message: 'too soon' });
    await a;
    expect(end).not.toHaveBeenCalled();
    const b = p.midgameAd();
    expect(sdk.calls.filter((c) => c === 'ad:midgame').length).toBe(2);
    sdk.lastAd!.cb.adError({ code: 'unfilled', message: '' });
    await b;
  });

  it('rewarded ad resolves true on adFinished and false on adError', async () => {
    const ok = p.rewardedAd();
    expect(sdk.lastAd?.type).toBe('rewarded');
    sdk.lastAd!.cb.adStarted();
    sdk.lastAd!.cb.adFinished();
    await expect(ok).resolves.toBe(true);

    const fail = p.rewardedAd();
    sdk.lastAd!.cb.adError({ code: 'adsDisabled', message: 'basic launch' });
    await expect(fail).resolves.toBe(false);
    expect(p.adsAvailable).toBe(false);
  });

  it('a second ad request while one is running resolves false immediately', async () => {
    const a = p.rewardedAd();
    await expect(p.rewardedAd()).resolves.toBe(false);
    sdk.lastAd!.cb.adFinished();
    await expect(a).resolves.toBe(true);
  });

  it('ignores duplicate / late callbacks', async () => {
    const end = vi.fn();
    p.onAdEnd(end);
    const a = p.rewardedAd();
    const cb = sdk.lastAd!.cb;
    cb.adStarted();
    cb.adFinished();
    cb.adError({ code: 'other', message: '' });
    cb.adFinished();
    await expect(a).resolves.toBe(true);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('mute setting + change listener', () => {
    const seen: boolean[] = [];
    p.onSettingsChange((s) => seen.push(s.muteAudio));
    expect(p.isMuted()).toBe(false);
    sdk.settingsObj = { muteAudio: true };
    for (const l of sdk.settingsListeners) l({ muteAudio: true });
    expect(p.isMuted()).toBe(true);
    expect(seen).toEqual([true]);
  });

  it('uses the SDK data module for storage', () => {
    p.setItem('duggyrun.save', '{"coins":5}');
    expect(sdk.store.getItem('duggyrun.save')).toBe('{"coins":5}');
    expect(p.getItem('duggyrun.save')).toBe('{"coins":5}');
    sdk.store.setItem('other', 'x');
    expect(p.getItem('other')).toBe('x');
  });
});

describe('platform SDK edge cases', () => {
  afterEach(() => vi.useRealTimers());

  it('initial muteAudio is read after init and listeners registered before init are told', async () => {
    const sdk = fakeSdk({ muted: true });
    const p = new Platform({ loadSdk: () => Promise.resolve(sdk), storage: new MemStore() });
    const seen: boolean[] = [];
    p.onSettingsChange((s) => seen.push(s.muteAudio));
    await p.init();
    expect(p.isMuted()).toBe(true);
    expect(seen).toEqual([true]);
  });

  it('loading/gameplay requested before init is synced once the SDK is ready', async () => {
    const sdk = fakeSdk();
    const p = new Platform({ loadSdk: () => Promise.resolve(sdk), storage: new MemStore() });
    p.loadingStart();
    const ready = p.init();
    await ready;
    expect(sdk.calls).toEqual(['init', 'loadingStart']);
  });

  it('disabled environment → no SDK calls, local fallbacks', async () => {
    const sdk = fakeSdk({ env: 'disabled' });
    const fb = new MemStore();
    const p = new Platform({ loadSdk: () => Promise.resolve(sdk), storage: fb });
    await p.init();
    expect(p.environment).toBe('disabled');
    p.gameplayStart();
    await expect(p.rewardedAd()).resolves.toBe(true);
    await p.midgameAd();
    p.setItem('a', '1');
    expect(fb.getItem('a')).toBe('1');
    expect(sdk.store.getItem('a')).toBeNull();
    expect(sdk.calls).toEqual(['init']);
  });

  it('local environment works like crazygames', async () => {
    const sdk = fakeSdk({ env: 'local' });
    const p = new Platform({ loadSdk: () => Promise.resolve(sdk), storage: new MemStore() });
    await p.init();
    expect(p.environment).toBe('local');
    p.gameplayStart();
    expect(sdk.calls).toContain('gameplayStart');
  });

  it('slow init times out to disabled, then adopts the SDK late for events but keeps local storage', async () => {
    vi.useFakeTimers();
    const sdk = fakeSdk({ initDelay: 5000 });
    const fb = new MemStore();
    const p = new Platform({ loadSdk: () => Promise.resolve(sdk), storage: fb, initTimeoutMs: 1000 });
    const ready = p.init();
    await vi.advanceTimersByTimeAsync(1001);
    await ready;
    expect(p.environment).toBe('disabled');
    p.gameplayStart();
    expect(sdk.calls).toEqual(['init']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(p.environment).toBe('crazygames');
    expect(sdk.calls).toEqual(['init', 'gameplayStart']); // synced on adoption
    p.setItem('k', 'v');
    expect(fb.getItem('k')).toBe('v');
    expect(sdk.store.getItem('k')).toBeNull();
  });

  it('data module disabled (Progress Save toggle off) → falls back to local storage', async () => {
    const sdk = fakeSdk();
    sdk.dataThrows = 'dataModuleDisabled';
    const fb = new MemStore();
    fb.setItem('save', 'local');
    const p = new Platform({ loadSdk: () => Promise.resolve(sdk), storage: fb });
    await p.init();
    expect(p.getItem('save')).toBe('local');
    p.setItem('save', 'new');
    expect(fb.getItem('save')).toBe('new');
  });

  it('ad that never starts times out; requestAd throwing resolves false', async () => {
    vi.useFakeTimers();
    const sdk = fakeSdk();
    const p = new Platform({ loadSdk: () => Promise.resolve(sdk), storage: new MemStore(), adStartTimeoutMs: 2000 });
    const ready = p.init();
    await vi.advanceTimersByTimeAsync(1);
    await ready;
    const r = p.rewardedAd();
    await vi.advanceTimersByTimeAsync(2001);
    await expect(r).resolves.toBe(false);

    sdk.ad.requestAd = () => {
      throw new Error('boom');
    };
    await expect(p.rewardedAd()).resolves.toBe(false);
  });

  it('a started ad that never ends is released after the max duration', async () => {
    vi.useFakeTimers();
    const sdk = fakeSdk();
    const p = new Platform({ loadSdk: () => Promise.resolve(sdk), storage: new MemStore(), adMaxDurationMs: 60_000 });
    const ready = p.init();
    await vi.advanceTimersByTimeAsync(1);
    await ready;
    const end = vi.fn();
    p.onAdEnd(end);
    const m = p.midgameAd();
    sdk.lastAd!.cb.adStarted();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(end).not.toHaveBeenCalled(); // a 30 s ad is fine
    await vi.advanceTimersByTimeAsync(30_001);
    await m;
    expect(end).toHaveBeenCalledTimes(1);
    expect(p.adPlaying).toBe(false);
  });
});
