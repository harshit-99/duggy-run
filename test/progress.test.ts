import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_UPGRADE } from '../src/core/contracts';
import type { RunResult } from '../src/core/contracts';
import { getLevelConfig } from '../src/game/levels';
import {
  BIKES,
  UPGRADE_COSTS,
  getBikeDef,
  getBikeStats,
  getMaxedBikeStats,
  getUpgradeCost,
} from '../src/sim/progress/bikes';
import { Progress, SAVE_KEY, localDayKey, sanitizeSave, type ProgressStorage } from '../src/sim/progress/progress';

class MemStorage implements ProgressStorage {
  map = new Map<string, string>();
  writes = 0;
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.writes++;
    this.map.set(k, v);
  }
}

const run = (over: Partial<RunResult> = {}): RunResult => ({
  outcome: 'caught',
  level: 1,
  time: 42,
  runCoins: 30,
  bonusCoins: 65,
  stars: 2,
  nearMisses: 1,
  jumps: 0,
  crashes: 1,
  ...over,
});

function make(storage = new MemStorage(), now?: () => Date): { p: Progress; storage: MemStorage } {
  return { p: new Progress(storage, { defaultQuality: 'high', now, debounceMs: 300 }), storage };
}

describe('progress defaults', () => {
  it('starts with sensible defaults', async () => {
    const { p } = make();
    await p.load();
    const d = p.data;
    expect(d.version).toBe(1);
    expect(d.coins).toBe(0);
    expect(d.highestLevel).toBe(1);
    expect(d.currentLevel).toBe(1);
    expect(d.selectedBike).toBe('scooty');
    expect(d.ownedBikes).toEqual(['scooty']);
    expect(d.settings).toEqual({ sfx: 0.8, music: 0.5, quality: 'high' });
    expect(d.tutorialDone).toBe(false);
    expect(d.daily).toEqual({ lastClaim: null, streak: 0 });
    expect(d.stats).toEqual({ runs: 0, catches: 0, crashes: 0, coinsEarned: 0 });
  });

  it('uses the injected default quality (weak device → low)', async () => {
    const p = new Progress(new MemStorage(), { defaultQuality: 'low' });
    await p.load();
    expect(p.data.settings.quality).toBe('low');
  });

  it('selected bike resolves to the Zippy scooter stats + default colour', () => {
    const { p } = make();
    const sel = p.getSelectedBike();
    expect(sel.def.id).toBe('scooty');
    expect(sel.color).toBe(BIKES[0].colors[0]);
    expect(sel.stats).toEqual(getBikeStats(BIKES[0], { engine: 0, handling: 0, nitro: 0 }));
  });
});

describe('recordRun', () => {
  it('caught unlocks + selects the next level and records stats, stars and best time', () => {
    const { p } = make();
    p.recordRun(run({ level: 1, stars: 2, time: 50, crashes: 2 }));
    expect(p.data.highestLevel).toBe(2);
    expect(p.data.currentLevel).toBe(2);
    expect(p.data.stats).toMatchObject({ runs: 1, catches: 1, crashes: 2 });
    expect(p.data.stars[1]).toBe(2);
    expect(p.data.bestTimes[1]).toBe(50);

    // replaying level 1: keeps best stars/time, highestLevel stays, currentLevel → 2
    p.recordRun(run({ level: 1, stars: 1, time: 60, crashes: 0 }));
    expect(p.data.stars[1]).toBe(2);
    expect(p.data.bestTimes[1]).toBe(50);
    p.recordRun(run({ level: 1, stars: 3, time: 40, crashes: 0 }));
    expect(p.data.stars[1]).toBe(3);
    expect(p.data.bestTimes[1]).toBe(40);
    expect(p.data.highestLevel).toBe(2);
  });

  it('escaped only counts the run', () => {
    const { p } = make();
    p.recordRun(run({ outcome: 'escaped', stars: 0, crashes: 3 }));
    expect(p.data.highestLevel).toBe(1);
    expect(p.data.currentLevel).toBe(1);
    expect(p.data.stats).toMatchObject({ runs: 1, catches: 0, crashes: 3 });
    expect(p.data.stars[1]).toBeUndefined();
  });

  it('does not add coins', () => {
    const { p } = make();
    p.recordRun(run({ runCoins: 500, bonusCoins: 500 }));
    expect(p.data.coins).toBe(0);
  });

  it('notifies listeners and saves debounced', () => {
    vi.useFakeTimers();
    try {
      const { p, storage } = make();
      const cb = vi.fn();
      const off = p.onChange(cb);
      p.recordRun(run());
      p.addCoins(10);
      p.addCoins(5);
      expect(cb).toHaveBeenCalledTimes(3);
      expect(storage.writes).toBe(0);
      vi.advanceTimersByTime(299);
      expect(storage.writes).toBe(0);
      vi.advanceTimersByTime(2);
      expect(storage.writes).toBe(1);
      const saved = JSON.parse(storage.getItem(SAVE_KEY)!);
      expect(saved.coins).toBe(15);
      expect(saved.highestLevel).toBe(2);
      off();
      p.addCoins(1);
      expect(cb).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('coins, bikes and upgrades', () => {
  it('addCoins tracks coinsEarned; trySpend checks the balance', () => {
    const { p } = make();
    p.addCoins(100);
    p.addCoins(-50);
    p.addCoins(Number.NaN);
    expect(p.data.coins).toBe(100);
    expect(p.data.stats.coinsEarned).toBe(100);
    expect(p.trySpend(150)).toBe(false);
    expect(p.trySpend(60)).toBe(true);
    expect(p.data.coins).toBe(40);
    expect(p.data.stats.coinsEarned).toBe(100);
  });

  it('buying a bike needs coins, charges the price and selects it', () => {
    const { p } = make();
    const street = getBikeDef('street150');
    p.addCoins(street.price - 1);
    expect(p.buyBike('street150')).toBe(false);
    expect(p.ownsBike('street150')).toBe(false);
    p.addCoins(1);
    expect(p.buyBike('street150')).toBe(true);
    expect(p.data.coins).toBe(0);
    expect(p.ownsBike('street150')).toBe(true);
    expect(p.data.selectedBike).toBe('street150');
    // already owned → true, no charge
    expect(p.buyBike('street150')).toBe(true);
    expect(p.data.coins).toBe(0);
    p.selectBike('scooty');
    expect(p.data.selectedBike).toBe('scooty');
    p.selectBike('thunder'); // not owned → ignored
    expect(p.data.selectedBike).toBe('scooty');
  });

  it('upgrades cost coins, follow the cost table and stop at MAX_UPGRADE', () => {
    const { p } = make();
    expect(p.upgradeCost('scooty', 'engine')).toBe(UPGRADE_COSTS[0]);
    expect(p.buyUpgrade('scooty', 'engine')).toBe(false); // broke
    p.addCoins(100_000);
    let spent = 0;
    for (let i = 0; i < MAX_UPGRADE; i++) {
      const cost = p.upgradeCost('scooty', 'engine')!;
      expect(cost).toBe(UPGRADE_COSTS[i]);
      expect(p.buyUpgrade('scooty', 'engine')).toBe(true);
      spent += cost;
    }
    expect(p.getUpgrades('scooty').engine).toBe(MAX_UPGRADE);
    expect(p.upgradeCost('scooty', 'engine')).toBeNull();
    expect(p.buyUpgrade('scooty', 'engine')).toBe(false);
    expect(p.data.coins).toBe(100_000 - spent);
    expect(p.getSelectedBike().stats.topSpeed).toBeCloseTo(BIKES[0].base.topSpeed * 1.25);
  });

  it('cannot upgrade a bike you do not own; pricier bikes have pricier upgrades', () => {
    const { p } = make();
    p.addCoins(100_000);
    expect(p.buyUpgrade('thunder', 'nitro')).toBe(false);
    const scooty = p.upgradeCost('scooty', 'nitro')!;
    const thunder = p.upgradeCost('thunder', 'nitro')!;
    expect(thunder).toBeGreaterThan(scooty);
    expect(getUpgradeCost('thunder', MAX_UPGRADE)).toBeNull();
  });

  it('getUpgrades returns a copy', () => {
    const { p } = make();
    const u = p.getUpgrades('scooty');
    u.engine = 5;
    expect(p.getUpgrades('scooty').engine).toBe(0);
  });

  it('bike colour is clamped to the palette', () => {
    const { p } = make();
    p.setBikeColor('scooty', 2);
    expect(p.getSelectedBike().color).toBe(BIKES[0].colors[2]);
    p.setBikeColor('scooty', 99);
    expect(p.data.bikeColor.scooty).toBe(BIKES[0].colors.length - 1);
  });

  it('settings are clamped and validated', () => {
    const { p } = make();
    p.setSettings({ sfx: 2, music: -1 });
    expect(p.data.settings).toMatchObject({ sfx: 1, music: 0 });
    p.setSettings({ quality: 'ultra' as never });
    expect(p.data.settings.quality).toBe('high');
    p.setSettings({ quality: 'low' });
    expect(p.data.settings.quality).toBe('low');
  });
});

describe('daily reward', () => {
  afterEach(() => vi.useRealTimers());

  it('is claimable once per local day and the streak grows on consecutive days', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 10, 9, 0));
    const { p } = make(); // uses the real (mocked) Date
    expect(p.canClaimDaily()).toBe(true);
    expect(p.dailyRewardAmount()).toBe(75); // streak 1
    expect(p.claimDaily()).toBe(75);
    expect(p.data.daily).toEqual({ lastClaim: '2026-01-10', streak: 1 });
    expect(p.data.coins).toBe(75);
    expect(p.data.stats.coinsEarned).toBe(75);
    expect(p.canClaimDaily()).toBe(false);
    expect(p.claimDaily()).toBe(0);
    expect(p.dailyRewardAmount()).toBe(100); // tomorrow's amount

    vi.setSystemTime(new Date(2026, 0, 10, 23, 59));
    expect(p.canClaimDaily()).toBe(false);

    vi.setSystemTime(new Date(2026, 0, 11, 0, 1)); // next local day
    expect(p.canClaimDaily()).toBe(true);
    expect(p.claimDaily()).toBe(100);
    expect(p.data.daily.streak).toBe(2);
  });

  it('caps at streak 7 (225 coins) and resets after a missed day', () => {
    let now = new Date(2026, 1, 25, 12);
    const { p } = make(undefined, () => now);
    const amounts: number[] = [];
    for (let i = 0; i < 9; i++) {
      amounts.push(p.claimDaily());
      now = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12); // crosses month end
    }
    expect(amounts).toEqual([75, 100, 125, 150, 175, 200, 225, 225, 225]);
    expect(p.data.daily.streak).toBe(9);
    // skip a day
    now = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
    expect(p.dailyRewardAmount()).toBe(75);
    expect(p.claimDaily()).toBe(75);
    expect(p.data.daily.streak).toBe(1);
  });

  it('localDayKey uses the local calendar', () => {
    expect(localDayKey(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31');
    expect(localDayKey(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01');
  });
});

describe('save / load robustness', () => {
  it('round-trips a save', async () => {
    vi.useFakeTimers();
    try {
      const storage = new MemStorage();
      const a = new Progress(storage, { defaultQuality: 'high' });
      a.addCoins(5000);
      a.buyBike('dirtking');
      a.buyUpgrade('dirtking', 'handling');
      a.setBikeColor('dirtking', 3);
      a.recordRun(run({ level: 4 }));
      a.flush();
      const b = new Progress(storage, { defaultQuality: 'high' });
      await b.load();
      expect(b.data).toEqual(a.data);
      expect(b.getSelectedBike().def.id).toBe('dirtking');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['not json', '{{{oops'],
    ['null', 'null'],
    ['array', '[1,2,3]'],
    ['number', '42'],
    ['string', '"hello"'],
  ])('recovers from a corrupt save (%s)', async (_name, text) => {
    const storage = new MemStorage();
    storage.map.set(SAVE_KEY, text);
    const p = new Progress(storage, { defaultQuality: 'high' });
    await p.load();
    expect(p.data.coins).toBe(0);
    expect(p.data.ownedBikes).toEqual(['scooty']);
    expect(p.getSelectedBike().def.id).toBe('scooty');
  });

  it('repairs individual bad fields while keeping the good ones', async () => {
    const storage = new MemStorage();
    storage.map.set(
      SAVE_KEY,
      JSON.stringify({
        version: 7,
        coins: 1234.9,
        highestLevel: 'abc',
        currentLevel: 50,
        selectedBike: 'thunder', // not owned
        ownedBikes: ['street150', 'hoverbike', 42, 'street150'],
        bikeColor: { street150: 99, scooty: -3, nope: 1 },
        upgrades: { street150: { engine: 9, handling: -2, nitro: '3' }, scooty: 'bad', ufo: { engine: 1 } },
        settings: { sfx: 5, music: 'loud', quality: 'ultra' },
        stars: { 1: 3, 2: 9, abc: 2, '-4': 1, 3: 'x' },
        bestTimes: { 1: 33.3, 2: -5, 3: Infinity },
        stats: { runs: -1, catches: 3.7, crashes: null, coinsEarned: 1e3 },
        tutorialDone: 'yes',
        daily: { lastClaim: 'yesterday', streak: 5 },
      }),
    );
    const p = new Progress(storage, { defaultQuality: 'low' });
    await p.load();
    const d = p.data;
    expect(d.version).toBe(1);
    expect(d.coins).toBe(1234);
    expect(d.highestLevel).toBe(1);
    expect(d.currentLevel).toBe(1);
    expect(d.ownedBikes).toEqual(['scooty', 'street150']);
    expect(d.selectedBike).toBe('scooty');
    expect(d.bikeColor).toEqual({ scooty: 0, street150: getBikeDef('street150').colors.length - 1 });
    expect(d.upgrades.street150).toEqual({ engine: MAX_UPGRADE, handling: 0, nitro: 3 });
    expect(d.upgrades.scooty).toEqual({ engine: 0, handling: 0, nitro: 0 });
    expect(Object.keys(d.upgrades).sort()).toEqual(['scooty', 'street150']);
    expect(d.settings).toEqual({ sfx: 1, music: 0.5, quality: 'low' });
    expect(d.stars).toEqual({ 1: 3, 2: 3 });
    expect(d.bestTimes).toEqual({ 1: 33.3 });
    expect(d.stats).toEqual({ runs: 0, catches: 3, crashes: 0, coinsEarned: 1000 });
    expect(d.tutorialDone).toBe(false);
    expect(d.daily).toEqual({ lastClaim: null, streak: 0 });
    // and the game keeps working
    expect(p.getSelectedBike().stats.topSpeed).toBeGreaterThan(0);
  });

  it('survives a throwing storage', async () => {
    const bad: ProgressStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      ready: () => Promise.reject(new Error('no sdk')),
    };
    const p = new Progress(bad, { defaultQuality: 'high' });
    await expect(p.load()).resolves.toBeUndefined();
    p.addCoins(10);
    expect(() => p.flush()).not.toThrow();
    expect(p.data.coins).toBe(10);
  });

  it('sanitizeSave never throws on garbage', () => {
    for (const g of [undefined, 0, '', [], { coins: {} }, { settings: [] }, { stars: [] }, { daily: 'x' }]) {
      expect(() => sanitizeSave(g)).not.toThrow();
    }
  });
});

describe('bike balance', () => {
  let scooty: ReturnType<typeof getBikeStats>;
  beforeEach(() => {
    scooty = getBikeStats(getBikeDef('scooty'), { engine: 0, handling: 0, nitro: 0 });
  });

  it('has the four bikes with 4–6 colours each, priced by tier', () => {
    expect(BIKES.map((b) => b.id)).toEqual(['scooty', 'street150', 'dirtking', 'thunder']);
    expect(BIKES.map((b) => b.price)).toEqual([0, 600, 1500, 3500]);
    for (const b of BIKES) {
      expect(b.colors.length).toBeGreaterThanOrEqual(4);
      expect(b.colors.length).toBeLessThanOrEqual(6);
    }
  });

  it('free Zippy scooter easily out-runs the level 1–3 dog', () => {
    for (const lvl of [1, 2, 3]) {
      const c = getLevelConfig(lvl);
      expect(scooty.topSpeed).toBeGreaterThan(c.dogCruiseSpeed * 1.5);
      expect(scooty.topSpeed).toBeGreaterThan(c.dogSprintSpeed);
    }
  });

  it('stock Zippy scooter falls behind the sprinting dog around levels 8–10', () => {
    const c = getLevelConfig(9);
    expect(scooty.topSpeed).toBeLessThan(c.dogSprintSpeed);
    const maxScooty = getMaxedBikeStats(getBikeDef('scooty'));
    expect(maxScooty.topSpeed).toBeGreaterThan(c.dogSprintSpeed);
  });

  it('every next bike is faster; Dirt King handles best; maxed Thunder R ≈ 46 m/s', () => {
    const base = BIKES.map((b) => b.base.topSpeed);
    expect([...base].sort((a, b) => a - b)).toEqual(base);
    const dirt = getBikeDef('dirtking').base;
    for (const b of BIKES) {
      expect(dirt.handling).toBeGreaterThanOrEqual(b.base.handling);
      expect(dirt.grip).toBeGreaterThanOrEqual(b.base.grip);
    }
    const thunder = getMaxedBikeStats(getBikeDef('thunder'));
    expect(thunder.topSpeed).toBeGreaterThan(45);
    expect(thunder.topSpeed).toBeLessThan(47.5);
    const l15 = getLevelConfig(15);
    expect(thunder.topSpeed).toBeGreaterThan(l15.dogSprintSpeed * 1.4);
  });

  it('upgrades are clamped and grip never exceeds the cap', () => {
    const s = getBikeStats(getBikeDef('dirtking'), { engine: 99, handling: 99, nitro: -3 });
    const m = getMaxedBikeStats(getBikeDef('dirtking'));
    expect(s.topSpeed).toBeCloseTo(m.topSpeed);
    expect(s.grip).toBeLessThanOrEqual(0.98);
    expect(s.nitroCapacity).toBe(getBikeDef('dirtking').base.nitroCapacity);
  });
});
