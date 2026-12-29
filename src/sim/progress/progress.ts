import { MAX_UPGRADE } from '../../core/contracts';
import type {
  BikeDef,
  BikeId,
  BikeStats,
  IProgress,
  Quality,
  RunResult,
  SaveData,
  Settings,
  UpgradeKind,
  UpgradeLevels,
} from '../../core/contracts';
import { platform } from '../../platform';
import { BIKES, BIKE_IDS, emptyUpgrades, getBikeDef, getBikeStats, getUpgradeCost, isBikeId } from './bikes';

export const SAVE_KEY = 'duggyrun.save';
const SAVE_DEBOUNCE_MS = 300;
const MAX_COINS = 999_999_999;
const MAX_LEVEL = 9999;

/** Storage backend used by Progress (the platform wrapper in the game, a fake in tests). */
export interface ProgressStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  /** Awaited before reading (e.g. SDK init so the data module is ready). */
  ready?(): Promise<void>;
}

export interface ProgressOptions {
  /** Device-based default quality (default: auto-detect). */
  defaultQuality?: Quality;
  /** Clock for the daily reward (default: new Date()). */
  now?: () => Date;
  /** Save debounce in ms (default 300). */
  debounceMs?: number;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Weak device heuristic: touch device with ≤ 4 GB RAM or ≤ 4 cores. */
export function detectDefaultQuality(): Quality {
  try {
    if (typeof navigator === 'undefined') return 'high';
    const nav = navigator as Navigator & { deviceMemory?: number };
    const touch =
      (typeof nav.maxTouchPoints === 'number' && nav.maxTouchPoints > 0) ||
      (typeof window !== 'undefined' && 'ontouchstart' in window);
    if (!touch) return 'high';
    const mem = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : Infinity;
    const cores = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 ? nav.hardwareConcurrency : Infinity;
    return mem <= 4 || cores <= 4 ? 'low' : 'high';
  } catch {
    return 'high';
  }
}

/** Local calendar day key, e.g. "2026-12-27". */
export function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function previousDayKey(d: Date): string {
  return localDayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
}

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function int(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function unit(v: unknown, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : def;
}

export function createDefaultSave(quality: Quality = 'high'): SaveData {
  return {
    version: 1,
    coins: 0,
    highestLevel: 1,
    currentLevel: 1,
    selectedBike: 'scooty',
    ownedBikes: ['scooty'],
    bikeColor: {},
    upgrades: {},
    settings: { sfx: 0.8, music: 0.5, quality },
    stars: {},
    bestTimes: {},
    stats: { runs: 0, catches: 0, crashes: 0, coinsEarned: 0 },
    tutorialDone: false,
    daily: { lastClaim: null, streak: 0 },
  };
}

function sanitizeUpgrades(v: unknown): UpgradeLevels {
  const o = isObj(v) ? v : {};
  return {
    engine: int(o.engine, 0, 0, MAX_UPGRADE),
    handling: int(o.handling, 0, 0, MAX_UPGRADE),
    nitro: int(o.nitro, 0, 0, MAX_UPGRADE),
  };
}

function sanitizeLevelRecord(v: unknown, valid: (n: number) => number | null): Record<number, number> {
  const out: Record<number, number> = {};
  if (!isObj(v)) return out;
  for (const [k, raw] of Object.entries(v)) {
    const level = Number(k);
    if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) continue;
    const val = valid(typeof raw === 'number' ? raw : Number.NaN);
    if (val !== null) out[level] = val;
  }
  return out;
}

/** Turn any parsed JSON (or garbage) into a valid SaveData. Never throws. */
export function sanitizeSave(raw: unknown, quality: Quality = 'high'): SaveData {
  const d = createDefaultSave(quality);
  if (!isObj(raw)) return d;

  d.coins = int(raw.coins, 0, 0, MAX_COINS);
  d.highestLevel = int(raw.highestLevel, 1, 1, MAX_LEVEL);
  d.currentLevel = int(raw.currentLevel, d.highestLevel, 1, d.highestLevel);

  const owned = new Set<BikeId>(['scooty']);
  if (Array.isArray(raw.ownedBikes)) for (const id of raw.ownedBikes) if (isBikeId(id)) owned.add(id);
  d.ownedBikes = BIKE_IDS.filter((id) => owned.has(id));
  d.selectedBike = isBikeId(raw.selectedBike) && owned.has(raw.selectedBike) ? raw.selectedBike : 'scooty';

  if (isObj(raw.bikeColor)) {
    for (const def of BIKES) {
      const c = raw.bikeColor[def.id];
      if (c !== undefined) d.bikeColor[def.id] = int(c, 0, 0, def.colors.length - 1);
    }
  }
  if (isObj(raw.upgrades)) {
    for (const id of BIKE_IDS) {
      if (raw.upgrades[id] !== undefined) d.upgrades[id] = sanitizeUpgrades(raw.upgrades[id]);
    }
  }

  if (isObj(raw.settings)) {
    const s = raw.settings;
    d.settings = {
      sfx: unit(s.sfx, d.settings.sfx),
      music: unit(s.music, d.settings.music),
      quality: s.quality === 'low' || s.quality === 'high' ? s.quality : quality,
    };
  }

  d.stars = sanitizeLevelRecord(raw.stars, (n) => (Number.isFinite(n) ? Math.min(3, Math.max(0, Math.floor(n))) : null));
  d.bestTimes = sanitizeLevelRecord(raw.bestTimes, (n) => (Number.isFinite(n) && n > 0 ? n : null));

  if (isObj(raw.stats)) {
    const s = raw.stats;
    d.stats = {
      runs: int(s.runs, 0, 0, Number.MAX_SAFE_INTEGER),
      catches: int(s.catches, 0, 0, Number.MAX_SAFE_INTEGER),
      crashes: int(s.crashes, 0, 0, Number.MAX_SAFE_INTEGER),
      coinsEarned: int(s.coinsEarned, 0, 0, Number.MAX_SAFE_INTEGER),
    };
  }

  d.tutorialDone = raw.tutorialDone === true;

  if (isObj(raw.daily)) {
    const lc = raw.daily.lastClaim;
    d.daily = {
      lastClaim: typeof lc === 'string' && DAY_KEY_RE.test(lc) ? lc : null,
      streak: int(raw.daily.streak, 0, 0, 100_000),
    };
    if (d.daily.lastClaim === null) d.daily.streak = 0;
  }
  return d;
}

const defaultStorage: ProgressStorage = {
  getItem: (k) => platform.getItem(k),
  setItem: (k, v) => platform.setItem(k, v),
  ready: () => platform.init(),
};

/* ------------------------------------------------------------------ */
/* Progress                                                            */
/* ------------------------------------------------------------------ */

export class Progress implements IProgress {
  private _data: SaveData;
  private readonly storage: ProgressStorage;
  private readonly quality: Quality;
  private readonly clock: () => Date;
  private readonly debounceMs: number;
  private readonly listeners = new Set<() => void>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(storage: ProgressStorage = defaultStorage, opts: ProgressOptions = {}) {
    this.storage = storage;
    this.quality = opts.defaultQuality ?? detectDefaultQuality();
    this.clock = opts.now ?? (() => new Date());
    this.debounceMs = opts.debounceMs ?? SAVE_DEBOUNCE_MS;
    this._data = createDefaultSave(this.quality);
  }

  get data(): SaveData {
    return this._data;
  }

  /* ------------------------------ persistence ----------------------------- */

  async load(): Promise<void> {
    try {
      await this.storage.ready?.();
    } catch {
      /* storage still usable via fallbacks */
    }
    let raw: unknown = null;
    try {
      const text = this.storage.getItem(SAVE_KEY);
      if (text) raw = JSON.parse(text);
    } catch (e) {
      console.warn('[progress] corrupt save ignored', e);
      raw = null;
    }
    this._data = sanitizeSave(raw, this.quality);
    this.notify();
  }

  save(): void {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.writeNow();
    }, this.debounceMs);
  }

  /** Write immediately (e.g. on pagehide). */
  flush(): void {
    if (this.saveTimer === null) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.writeNow();
  }

  private writeNow(): void {
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify(this._data));
    } catch (e) {
      console.warn('[progress] save failed', e);
    }
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notify(): void {
    for (const cb of [...this.listeners]) {
      try {
        cb();
      } catch (e) {
        console.error(e);
      }
    }
  }

  /** Persist + notify listeners. */
  private changed(): void {
    this.save();
    this.notify();
  }

  /* -------------------------------- coins --------------------------------- */

  addCoins(n: number): void {
    if (!Number.isFinite(n) || n <= 0) return;
    const add = Math.floor(n);
    if (add <= 0) return;
    this._data.coins = Math.min(MAX_COINS, this._data.coins + add);
    this._data.stats.coinsEarned += add;
    this.changed();
  }

  trySpend(n: number): boolean {
    if (!Number.isFinite(n) || n < 0) return false;
    const cost = Math.ceil(n);
    if (this._data.coins < cost) return false;
    if (cost === 0) return true;
    this._data.coins -= cost;
    this.changed();
    return true;
  }

  /* --------------------------------- runs --------------------------------- */

  recordRun(r: RunResult): void {
    const d = this._data;
    d.stats.runs += 1;
    const crashes = Number.isFinite(r.crashes) ? Math.max(0, Math.floor(r.crashes)) : 0;
    d.stats.crashes += crashes;
    const level = Math.min(MAX_LEVEL, Math.max(1, Math.floor(Number.isFinite(r.level) ? r.level : 1)));
    if (r.outcome === 'caught') {
      d.stats.catches += 1;
      const stars = Math.min(3, Math.max(0, Math.floor(Number.isFinite(r.stars) ? r.stars : 0)));
      d.stars[level] = Math.max(d.stars[level] ?? 0, stars);
      if (Number.isFinite(r.time) && r.time > 0) {
        const best = d.bestTimes[level];
        d.bestTimes[level] = best === undefined ? r.time : Math.min(best, r.time);
      }
      const next = Math.min(MAX_LEVEL, level + 1);
      d.highestLevel = Math.max(d.highestLevel, next);
      d.currentLevel = next;
    }
    this.changed();
  }

  /** Pick which unlocked level PLAY starts (clamped to 1..highestLevel). */
  setCurrentLevel(level: number): void {
    const l = int(level, this._data.currentLevel, 1, this._data.highestLevel);
    if (l === this._data.currentLevel) return;
    this._data.currentLevel = l;
    this.changed();
  }

  setTutorialDone(done = true): void {
    if (this._data.tutorialDone === done) return;
    this._data.tutorialDone = done;
    this.changed();
  }

  /* --------------------------------- bikes -------------------------------- */

  ownsBike(id: BikeId): boolean {
    return this._data.ownedBikes.includes(id);
  }

  /** Buy (and select) a bike. Returns true when owned afterwards (already-owned = true, no charge). */
  buyBike(id: BikeId): boolean {
    if (!isBikeId(id)) return false;
    if (this.ownsBike(id)) return true;
    const def = getBikeDef(id);
    if (this._data.coins < def.price) return false;
    this._data.coins -= def.price;
    const owned = new Set(this._data.ownedBikes);
    owned.add(id);
    this._data.ownedBikes = BIKE_IDS.filter((b) => owned.has(b));
    this._data.selectedBike = id;
    this.changed();
    return true;
  }

  /** Select an owned bike (ignored when not owned). */
  selectBike(id: BikeId): void {
    if (!this.ownsBike(id) || this._data.selectedBike === id) return;
    this._data.selectedBike = id;
    this.changed();
  }

  /** Paint is free; index is clamped to the bike's palette. */
  setBikeColor(id: BikeId, colorIndex: number): void {
    if (!isBikeId(id)) return;
    const def = getBikeDef(id);
    const idx = int(colorIndex, 0, 0, def.colors.length - 1);
    if (this._data.bikeColor[id] === idx) return;
    this._data.bikeColor[id] = idx;
    this.changed();
  }

  getBikeColorIndex(id: BikeId): number {
    const def = getBikeDef(id);
    return int(this._data.bikeColor[id], 0, 0, def.colors.length - 1);
  }

  getUpgrades(id: BikeId): UpgradeLevels {
    const u = this._data.upgrades[id];
    return u ? { engine: u.engine, handling: u.handling, nitro: u.nitro } : emptyUpgrades();
  }

  upgradeCost(id: BikeId, kind: UpgradeKind): number | null {
    if (!isBikeId(id)) return null;
    return getUpgradeCost(id, this.getUpgrades(id)[kind]);
  }

  buyUpgrade(id: BikeId, kind: UpgradeKind): boolean {
    if (!this.ownsBike(id)) return false;
    const cost = this.upgradeCost(id, kind);
    if (cost === null || this._data.coins < cost) return false;
    const up = this.getUpgrades(id);
    up[kind] = Math.min(MAX_UPGRADE, up[kind] + 1);
    this._data.coins -= cost;
    this._data.upgrades[id] = up;
    this.changed();
    return true;
  }

  getSelectedBike(): { def: BikeDef; color: number; stats: BikeStats } {
    const id = this.ownsBike(this._data.selectedBike) ? this._data.selectedBike : 'scooty';
    const def = getBikeDef(id);
    return {
      def,
      color: def.colors[this.getBikeColorIndex(id)] ?? def.colors[0],
      stats: getBikeStats(def, this.getUpgrades(id)),
    };
  }

  /* ------------------------------- settings ------------------------------- */

  setSettings(patch: Partial<Settings>): void {
    const s = this._data.settings;
    const next: Settings = {
      sfx: patch.sfx !== undefined ? unit(patch.sfx, s.sfx) : s.sfx,
      music: patch.music !== undefined ? unit(patch.music, s.music) : s.music,
      quality: patch.quality === 'low' || patch.quality === 'high' ? patch.quality : s.quality,
    };
    if (next.sfx === s.sfx && next.music === s.music && next.quality === s.quality) return;
    this._data.settings = next;
    this.changed();
  }

  /* --------------------------------- daily -------------------------------- */

  canClaimDaily(): boolean {
    return this._data.daily.lastClaim !== localDayKey(this.clock());
  }

  /**
   * Streak value of the next claim: continues when the last claim was yesterday, else 1.
   * When already claimed today it is tomorrow's value (streak + 1).
   */
  nextDailyStreak(): number {
    const now = this.clock();
    const { lastClaim, streak } = this._data.daily;
    if (lastClaim === localDayKey(now) || lastClaim === previousDayKey(now)) return streak + 1;
    return 1;
  }

  /** Coins the next daily claim grants: 50 + 25 * min(streak, 7). */
  dailyRewardAmount(): number {
    return 50 + 25 * Math.min(this.nextDailyStreak(), 7);
  }

  claimDaily(): number {
    if (!this.canClaimDaily()) return 0;
    const amount = this.dailyRewardAmount();
    const streak = this.nextDailyStreak();
    this._data.daily = { lastClaim: localDayKey(this.clock()), streak };
    this._data.coins = Math.min(MAX_COINS, this._data.coins + amount);
    this._data.stats.coinsEarned += amount;
    this.changed();
    return amount;
  }

  /* --------------------------------- misc --------------------------------- */

  /** Wipe all progress (keeps settings). */
  resetAll(): void {
    const settings = { ...this._data.settings };
    this._data = createDefaultSave(this.quality);
    this._data.settings = settings;
    this.changed();
  }
}

export const progress: Progress = new Progress();

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const flush = (): void => progress.flush();
  window.addEventListener('pagehide', flush);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }
}
