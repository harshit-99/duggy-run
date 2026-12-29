import type { HudData, IUI, RunResult, UIHandlers } from '../core/contracts';
import { progress } from '../sim/progress/progress';
import { h } from './dom';
import { coinBurst, Fx } from './fx';
import { Hud } from './hud';
import { injectStyles } from './styles';
import { DailyPopup } from './screens/daily';
import { GarageScreen } from './screens/garage';
import { LoadingScreen } from './screens/loading';
import { MenuScreen } from './screens/menu';
import { PauseScreen } from './screens/pause';
import { ResultScreen } from './screens/result';
import { SettingsScreen } from './screens/settings';

type Mode = 'none' | 'loading' | 'menu' | 'hud' | 'pause' | 'result' | 'garage' | 'settings';

/**
 * DOM/CSS user interface: loading, main menu (+ daily reward, level select), HUD,
 * pause, results, garage and settings. All styling is injected from ./styles.
 */
export class UI implements IUI {
  private readonly hud: Hud;
  private readonly fx: Fx;
  private readonly loading: LoadingScreen;
  private readonly menu: MenuScreen;
  private readonly daily: DailyPopup;
  private readonly pause: PauseScreen;
  private readonly result: ResultScreen;
  private readonly garage: GarageScreen;
  private readonly settings: SettingsScreen;
  private readonly burstLayer: HTMLDivElement;

  private mode: Mode = 'none';
  private garageReturn: 'menu' | 'result' = 'menu';
  private settingsReturn: 'menu' | 'pause' = 'menu';
  private dailyDismissed = false;
  private dailyTimer = 0;
  /** While daily-reward coins are flying, the menu counter waits for them to land. */
  private holdMenuCoins = false;
  private armedKey: string | null = null;
  private armedBtn: HTMLButtonElement | null = null;
  private readonly unsubProgress: () => void;

  constructor(
    private readonly root: HTMLElement,
    private readonly handlers: UIHandlers,
  ) {
    injectStyles();
    root.classList.add('dr-ui');

    this.hud = new Hud(() => handlers.onPause());
    this.fx = new Fx();
    this.loading = new LoadingScreen();

    this.menu = new MenuScreen({
      onPlay: () => this.go(() => handlers.onPlay()),
      onGarage: () => this.openGarage('menu'),
      onSettings: () => this.openSettings('menu'),
      onDaily: () => this.openDaily(),
      onLevelSelected: (n) => {
        progress.data.currentLevel = n;
        progress.save();
        this.menu.render();
        handlers.onProgressChanged();
      },
    });

    this.daily = new DailyPopup(
      (panel) => this.claimDaily(panel),
      () => {
        this.dailyDismissed = true;
        this.daily.hide();
      },
    );

    this.pause = new PauseScreen({
      onResume: () => {
        this.pause.hide();
        this.settings.hide();
        this.mode = this.hud.isVisible ? 'hud' : 'none';
        this.blurUi();
        handlers.onResume();
      },
      onRestart: () => this.go(() => handlers.onRestart()),
      onSettings: () => this.openSettings('pause'),
      onMainMenu: () => this.go(() => handlers.onMainMenu()),
    });

    this.result = new ResultScreen({
      onNext: () => this.go(() => handlers.onNextLevel()),
      onRetry: () => this.go(() => handlers.onRestart()),
      onGarage: () => this.openGarage('result'),
      onMenu: () => this.go(() => handlers.onMainMenu()),
      onDoubleCoins: () => handlers.onDoubleCoins(),
    });

    this.garage = new GarageScreen(
      () => handlers.onProgressChanged(),
      () => this.closeGarage(),
    );

    this.settings = new SettingsScreen(
      () => handlers.onProgressChanged(),
      () => this.closeSettings(),
    );

    this.burstLayer = h('div', 'dr-burst');

    root.append(
      this.hud.speedLines,
      this.hud.el,
      this.fx.el,
      this.menu.el,
      this.result.el,
      this.garage.el,
      this.pause.el,
      this.settings.el,
      this.daily.el,
      this.loading.el,
      this.burstLayer,
    );

    this.unsubProgress = progress.onChange(() => this.onProgress());
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  /* ================================================================ IUI */

  showLoading(p: number): void {
    if (this.mode !== 'loading') {
      this.hideScreens();
      this.hud.hide();
      this.loading.el.style.opacity = '';
      this.loading.show();
      this.mode = 'loading';
    }
    this.loading.set(p);
  }

  showMenu(): void {
    const fromLoading = this.loading.visible;
    this.hideScreens(fromLoading);
    this.hud.hide();
    this.fx.clear();
    this.menu.render();
    this.syncCoins(false);
    this.menu.show();
    this.mode = 'menu';
    if (fromLoading) this.fadeOutLoading();
    if (!this.dailyDismissed && progress.canClaimDaily()) {
      this.dailyTimer = window.setTimeout(() => {
        this.dailyTimer = 0;
        if (this.mode === 'menu' && progress.canClaimDaily()) this.openDaily();
      }, fromLoading ? 900 : 600);
    }
  }

  showHud(): void {
    this.hideScreens();
    this.hud.reset();
    try {
      const s = progress.getSelectedBike().stats;
      this.hud.setGaugeMax(s.topSpeed * Math.max(1, s.nitroBoost) * 3.6 * 1.05);
    } catch {
      /* progress not ready – keep default gauge scale */
    }
    this.hud.show();
    this.mode = 'hud';
  }

  updateHud(d: HudData): void {
    if (this.hud.isVisible) this.hud.update(d);
  }

  flash(text: string, kind: 'info' | 'good' | 'bad' = 'info', duration = 1.3): void {
    this.fx.flash(text, kind, duration);
  }

  toast(text: string): void {
    this.fx.toast(text);
  }

  showIntroSkip(visible: boolean): void {
    this.fx.showSkip(visible);
  }

  showPause(): void {
    this.settings.hide();
    this.pause.show();
    this.mode = 'pause';
  }

  showResult(r: RunResult): void {
    this.hideScreens();
    this.hud.hide();
    this.fx.showSkip(false);
    this.result.build(r);
    this.syncCoins(false);
    this.result.show();
    this.mode = 'result';
  }

  hideAll(): void {
    this.hideScreens();
    this.hud.hide();
    this.fx.clear();
    this.mode = 'none';
  }

  /** Remove global listeners (not required by IUI; for hot-reload / teardown). */
  dispose(): void {
    this.unsubProgress();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.hud.dispose();
    this.root.replaceChildren();
    this.root.classList.remove('dr-ui');
  }

  /* ================================================================ internals */

  /** Hide the current screens, then hand control to the game. */
  private go(fn: () => void): void {
    this.hideScreens();
    this.mode = 'none';
    fn();
  }

  private hideScreens(keepLoading = false): void {
    if (this.dailyTimer) {
      clearTimeout(this.dailyTimer);
      this.dailyTimer = 0;
    }
    this.menu.hide();
    this.daily.hide();
    this.pause.hide();
    this.result.hide();
    this.garage.hide();
    this.settings.hide();
    if (!keepLoading) this.loading.hide();
    this.disarm();
    this.blurUi();
  }

  private fadeOutLoading(): void {
    const el = this.loading.el;
    if (typeof el.animate !== 'function') {
      this.loading.hide();
      return;
    }
    const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, easing: 'ease-out', fill: 'forwards' });
    a.onfinish = () => {
      a.cancel();
      if (this.mode !== 'loading') this.loading.hide();
    };
  }

  private blurUi(): void {
    const a = document.activeElement;
    if (a instanceof HTMLElement && this.root.contains(a)) a.blur();
  }

  private syncCoins(animate: boolean): void {
    const c = progress.data.coins;
    if (!this.holdMenuCoins) this.menu.coins.set(c, animate);
    this.garage.coins.set(c, animate);
    this.result.coins.set(c, animate);
  }

  private onProgress(): void {
    this.syncCoins(true);
    if (this.garage.visible) this.garage.requestRender();
    if (this.menu.visible) this.menu.refreshDaily();
  }

  private openGarage(from: 'menu' | 'result'): void {
    this.garageReturn = from;
    this.disarm();
    this.menu.hide();
    this.daily.hide();
    this.result.hide();
    this.garage.show();
    this.mode = 'garage';
  }

  private closeGarage(): void {
    this.garage.hide();
    if (this.garageReturn === 'result') {
      this.result.show();
      this.mode = 'result';
    } else {
      this.menu.render();
      this.menu.show();
      this.mode = 'menu';
    }
  }

  private openSettings(from: 'menu' | 'pause'): void {
    this.settingsReturn = from;
    this.disarm();
    this.pause.hide();
    this.daily.hide();
    this.settings.show();
    this.mode = 'settings';
  }

  private closeSettings(): void {
    this.settings.hide();
    if (this.settingsReturn === 'pause') {
      this.pause.show();
      this.mode = 'pause';
    } else {
      this.menu.show();
      this.mode = 'menu';
    }
  }

  private openDaily(): void {
    if (!progress.canClaimDaily()) {
      this.menu.refreshDaily();
      return;
    }
    this.daily.open(progress.dailyRewardAmount());
  }

  private claimDaily(panel: HTMLElement): void {
    const rect = panel.getBoundingClientRect();
    const target = this.menu.coins.el;
    this.holdMenuCoins = true;
    const amount = progress.claimDaily();
    this.daily.hide();
    this.dailyDismissed = true;
    this.menu.refreshDaily();
    const release = (): void => {
      this.holdMenuCoins = false;
      this.syncCoins(true);
    };
    if (amount > 0) {
      this.fx.flash(`+${amount}`, 'good', 1.2);
      coinBurst(this.burstLayer, rect, target, 16).then(release, release);
    } else {
      release();
    }
    this.handlers.onProgressChanged();
  }

  /* ---------------------------------------------------------------- keyboard */

  private primaryButton(code: string): HTMLButtonElement | null {
    switch (this.mode) {
      case 'menu':
        return this.daily.visible ? this.daily.claimBtn : this.menu.playBtn;
      case 'result':
        return performance.now() - this.result.shownAt > 600 ? this.result.primary : null;
      case 'pause':
        return code === 'Space' ? null : this.pause.resumeBtn;
      default:
        return null;
    }
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code !== 'Enter' && e.code !== 'NumpadEnter' && e.code !== 'Space') return;
    if (e.repeat || this.armedKey) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
    const b = this.primaryButton(e.code);
    if (!b || b.disabled) return;
    e.preventDefault();
    this.armedKey = e.code;
    this.armedBtn = b;
    b.classList.add('dr-kbd');
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (!this.armedKey || e.code !== this.armedKey) return;
    const b = this.armedBtn;
    this.disarm();
    if (!b || b.disabled || b !== this.primaryButton(e.code) || !b.isConnected) return;
    e.preventDefault();
    b.click();
  };

  private readonly onBlur = (): void => this.disarm();

  private disarm(): void {
    this.armedBtn?.classList.remove('dr-kbd');
    this.armedBtn = null;
    this.armedKey = null;
  }
}
