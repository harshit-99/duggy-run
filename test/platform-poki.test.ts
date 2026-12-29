import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = () => void;

/** Minimal window stand-in with event listeners and an optional PokiSDK. */
function fakeWindow() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    listeners,
    addEventListener: (type: string, fn: Listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: Listener) => listeners.get(type)?.delete(fn),
    dispatch(type: string) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn();
    },
    PokiSDK: undefined as unknown,
  };
}

function fakeSdk(opts: { rewardSuccess?: boolean; adStarts?: boolean } = {}) {
  const calls: string[] = [];
  let finishBreak: (() => void) | null = null;
  const sdk = {
    calls,
    init: vi.fn(async () => {
      calls.push('init');
    }),
    gameLoadingFinished: () => calls.push('gameLoadingFinished'),
    gameplayStart: () => calls.push('gameplayStart'),
    gameplayStop: () => calls.push('gameplayStop'),
    commercialBreak: (onStart?: () => void) => {
      calls.push('commercialBreak');
      if (opts.adStarts !== false) onStart?.();
      return new Promise<void>((resolve) => {
        finishBreak = resolve;
      });
    },
    rewardedBreak: (onStart?: () => void) => {
      calls.push('rewardedBreak');
      onStart?.();
      return Promise.resolve(opts.rewardSuccess ?? true);
    },
    endBreak: () => finishBreak?.(),
  };
  return sdk;
}

async function load() {
  vi.resetModules();
  return (await import('../src/platform/poki')).PokiPlatform;
}

describe('PokiPlatform', () => {
  let win: ReturnType<typeof fakeWindow>;

  beforeEach(() => {
    win = fakeWindow();
    vi.stubGlobal('window', win);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports loading first and gameplayStart only after the first input, without duplicates', async () => {
    const sdk = fakeSdk();
    win.PokiSDK = sdk;
    const PokiPlatform = await load();
    const p = new PokiPlatform();
    await p.init();
    p.loadingStop();
    p.loadingStop();
    p.gameplayStart();
    expect(sdk.calls).toEqual(['init', 'gameLoadingFinished']);
    win.dispatch('keydown');
    p.gameplayStart();
    p.gameplayStop();
    p.gameplayStop();
    expect(sdk.calls).toEqual(['init', 'gameLoadingFinished', 'gameplayStart', 'gameplayStop']);
  });

  it('never reports gameplayStart before gameLoadingFinished', async () => {
    const sdk = fakeSdk();
    win.PokiSDK = sdk;
    const PokiPlatform = await load();
    const p = new PokiPlatform();
    await p.init();
    win.dispatch('pointerdown');
    p.gameplayStart();
    expect(sdk.calls).toEqual(['init']);
    p.loadingStop();
    expect(sdk.calls).toEqual(['init', 'gameLoadingFinished', 'gameplayStart']);
  });

  it('stops gameplay before a commercial break, mutes via callbacks and defers events until it ends', async () => {
    const sdk = fakeSdk();
    win.PokiSDK = sdk;
    const PokiPlatform = await load();
    const p = new PokiPlatform();
    const seen: string[] = [];
    p.onAdStart(() => seen.push('adStart'));
    p.onAdEnd(() => seen.push('adEnd'));
    await p.init();
    p.loadingStop();
    win.dispatch('keydown');
    p.gameplayStart();
    const ad = p.midgameAd();
    expect(sdk.calls.slice(-2)).toEqual(['gameplayStop', 'commercialBreak']);
    p.gameplayStart(); // requested while the ad plays: must wait
    expect(sdk.calls.at(-1)).toBe('commercialBreak');
    sdk.endBreak();
    await ad;
    expect(seen).toEqual(['adStart', 'adEnd']);
    expect(sdk.calls.at(-1)).toBe('gameplayStart');
  });

  it('only grants rewards when the rewarded break succeeds', async () => {
    win.PokiSDK = fakeSdk({ rewardSuccess: false });
    let PokiPlatform = await load();
    let p = new PokiPlatform();
    await p.init();
    expect(await p.rewardedAd()).toBe(false);

    win.PokiSDK = fakeSdk({ rewardSuccess: true });
    PokiPlatform = await load();
    p = new PokiPlatform();
    await p.init();
    expect(await p.rewardedAd()).toBe(true);
  });

  it('keeps the game playable when the SDK is blocked and storage is unavailable', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    const PokiPlatform = await load();
    const p = new PokiPlatform();
    await p.init();
    p.loadingStop();
    p.gameplayStart();
    await expect(p.midgameAd()).resolves.toBeUndefined();
    expect(await p.rewardedAd()).toBe(false);
    p.setItem('k', 'v');
    expect(p.getItem('k')).toBe('v');
    expect(p.isMuted()).toBe(false);
  });
});
