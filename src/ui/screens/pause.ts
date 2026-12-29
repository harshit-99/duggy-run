import { ICONS } from '../icons';
import { button, h } from '../dom';
import { controlsCard, Layer, ribbon } from './common';

export interface PauseCallbacks {
  onResume(): void;
  onRestart(): void;
  onSettings(): void;
  onMainMenu(): void;
}

export class PauseScreen extends Layer {
  readonly resumeBtn: HTMLButtonElement;

  constructor(cb: PauseCallbacks) {
    super('dr-pause');
    const dim = h('div', 'dr-dim');
    const wrap = h('div', 'dr-modal-wrap dr-pause-wrap');
    const panel = h('div', 'dr-panel dr-pause-panel dr-popin');
    this.resumeBtn = button({
      cls: 'dr-g dr-big dr-wide dr-pulse',
      html: `${ICONS.play}<span>RESUME</span>`,
      onClick: () => cb.onResume(),
    });
    panel.append(
      ribbon('PAUSED', 'dr-t'),
      this.resumeBtn,
      button({ cls: 'dr-o dr-wide', html: `${ICONS.retry}<span>RESTART</span>`, onClick: () => cb.onRestart() }),
      button({ cls: 'dr-t dr-wide', html: `${ICONS.gear}<span>SETTINGS</span>`, onClick: () => cb.onSettings() }),
      button({ cls: 'dr-dk dr-wide', html: `${ICONS.home}<span>MAIN MENU</span>`, onClick: () => cb.onMainMenu() }),
    );
    wrap.append(panel, controlsCard('dr-popin'));
    this.el.append(dim, wrap);
  }
}
