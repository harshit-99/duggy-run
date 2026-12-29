import type { LevelConfig, ThemeId } from '../core/contracts';
import { clamp } from '../core/math';

const THEMES: ThemeId[] = ['colony', 'market', 'highway', 'night'];

/** Difficulty curve. Levels 1-3 colony, 4-6 market, 7-9 highway, 10-12 night, then repeat harder. */
export function getLevelConfig(level: number): LevelConfig {
  const n = Math.max(1, Math.floor(level));
  const d = clamp((n - 1) / 14, 0, 1); // 0 at level 1 → 1 at level 15+
  const extra = Math.max(0, n - 15) * 0.01;
  const theme = THEMES[Math.floor((n - 1) / 3) % THEMES.length];
  return {
    level: n,
    seed: 1000 + n * 7919,
    theme,
    dogCruiseSpeed: 13 + d * 7 + extra * 20,
    dogSprintSpeed: 21 + d * 9 + extra * 20,
    dogStamina: 20 + d * 30,
    dogTiredTime: 5 - d * 1.5,
    dogSwerviness: 0.25 + d * 0.6,
    startGap: 18,
    escapeGap: 170 - d * 80,
    catchRadius: 4.6 - d * 0.9,
    catchTime: 0.8 + d * 0.7,
    junctionChance: theme === 'highway' ? 0.12 : 0.28 + d * 0.12,
    curveChance: 0.45 + d * 0.2,
    obstacleDensity: 2.2 + d * 4,
    trafficDensity: theme === 'highway' ? 3 + d * 3 : 1 + d * 2.5,
    coinDensity: 6,
    rampChance: 0.08 + d * 0.07,
  };
}

export const THEME_NAMES: Record<ThemeId, string> = {
  colony: 'Sunny Colony',
  market: 'Bazaar Streets',
  highway: 'Open Highway',
  night: 'Midnight City',
};
