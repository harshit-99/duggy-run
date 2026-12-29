/**
 * Portal-agnostic platform API used by the game. Each build target provides one implementation:
 * - CrazyGames: ./platform.ts (default build)
 * - Poki:       ./poki.ts      (`npm run build:poki`)
 * The active implementation is chosen at build time via the `@platform-impl` alias (vite.config.ts).
 */
export interface GamePlatform {
  /** Load/initialise the portal SDK. Never rejects. */
  init(): Promise<void>;
  loadingStart(): void;
  loadingStop(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  /** Celebrate a big moment (no-op where unsupported). */
  happytime(): void;
  /** Interstitial at a natural break. Resolves when the game may continue. */
  midgameAd(): Promise<void>;
  /** Rewarded video. Resolves true only when the reward must be granted. */
  rewardedAd(): Promise<boolean>;
  /** Fired when an ad actually starts / ends playing (pause + mute the game). */
  onAdStart(cb: () => void): () => void;
  onAdEnd(cb: () => void): () => void;
  /** Portal-level audio settings (e.g. CrazyGames "mute audio"). */
  onSettingsChange(cb: (settings: { muteAudio: boolean }) => void): () => void;
  isMuted(): boolean;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  /** Request an ad break when a run starts from the menu (portal decides whether to show one). */
  readonly adBreakOnPlay?: boolean;
  /** Request an ad break when resuming from the pause menu. */
  readonly adBreakOnResume?: boolean;
}
