import type { GamePlatform } from './types';
import { platform as impl } from '@platform-impl';

/** The portal SDK wrapper for this build (CrazyGames by default, Poki with `--mode poki`). */
export const platform: GamePlatform = impl;
