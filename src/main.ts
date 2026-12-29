import { Game } from './game/Game';
import { platform } from './platform';
import { progress } from './sim/progress/progress';

async function boot(): Promise<void> {
  const container = document.getElementById('game')!;
  const uiRoot = document.getElementById('ui')!;
  const touchRoot = document.createElement('div');
  touchRoot.id = 'touch';
  touchRoot.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5';
  document.body.appendChild(touchRoot);

  // Keep the mouse wheel from scrolling the portal page around the game iframe (UI panels may still scroll).
  window.addEventListener(
    'wheel',
    (e) => {
      if (!(e.target instanceof Element) || !e.target.closest('#ui')) e.preventDefault();
    },
    { passive: false },
  );

  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');

  await platform.init();
  platform.loadingStart();
  await progress.load();

  const levelParam = Number(params.get('level'));
  if (levelParam > 0) {
    progress.data.currentLevel = Math.floor(levelParam);
    progress.data.highestLevel = Math.max(progress.data.highestLevel, progress.data.currentLevel);
  }
  const game = new Game({ container, uiRoot, touchRoot, debug });
  game.start({ skipMenu: params.has('play') });
  platform.loadingStop();
  hideBootSplash();
  if (debug) Object.assign(window as object, { __game: game, __progress: progress });
}

function hideBootSplash(): void {
  const el = document.getElementById('boot');
  if (!el) return;
  el.style.opacity = '0';
  setTimeout(() => el.remove(), 400);
}

boot().catch((err) => {
  console.error('Duggy Run failed to start', err);
  hideBootSplash();
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;font:700 20px system-ui;color:#023047;background:#8ecae6;text-align:center;padding:20px';
  el.textContent = 'Oops! Duggy Run could not start on this device. Please try reloading the page.';
  document.body.appendChild(el);
});
