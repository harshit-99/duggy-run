import type { Quality, Settings } from '../../core/contracts';
import { events } from '../../core/events';
import { progress } from '../../sim/progress/progress';
import { ICONS } from '../icons';
import { button, h } from '../dom';
import { Layer, ribbon } from './common';

export class SettingsScreen extends Layer {
  readonly backBtn: HTMLButtonElement;
  private readonly sfx: HTMLInputElement;
  private readonly music: HTMLInputElement;
  private readonly sfxVal: HTMLSpanElement;
  private readonly musicVal: HTMLSpanElement;
  private readonly qHigh: HTMLButtonElement;
  private readonly qLow: HTMLButtonElement;
  private notifyTimer = 0;

  constructor(
    private readonly onChanged: () => void,
    onBack: () => void,
  ) {
    super('dr-settings-layer');
    const dim = h('div', 'dr-dim');
    const wrap = h('div', 'dr-modal-wrap');
    const panel = h('div', 'dr-panel dr-settings dr-popin');

    const slider = (icon: string, label: string, key: 'sfx' | 'music'): [HTMLDivElement, HTMLInputElement, HTMLSpanElement] => {
      const row = h('div', 'dr-set-row', `${icon}<span>${label}</span>`);
      const input = h('input', 'dr-range');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '1';
      input.setAttribute('aria-label', label);
      const val = h('span', 'dr-val', '100%');
      input.addEventListener('input', () => {
        const v = Number(input.value) / 100;
        this.paintRange(input, val);
        progress.setSettings({ [key]: v } as Partial<Settings>);
        this.notifySoon();
      });
      input.addEventListener('change', () => {
        this.notifyNow();
        events.emit({ type: 'uiClick' });
      });
      row.append(input, val);
      return [row, input, val];
    };

    const [sfxRow, sfx, sfxVal] = slider(ICONS.speaker, 'SOUND', 'sfx');
    const [musRow, music, musicVal] = slider(ICONS.music, 'MUSIC', 'music');
    this.sfx = sfx;
    this.sfxVal = sfxVal;
    this.music = music;
    this.musicVal = musicVal;

    const qRow = h('div', 'dr-set-row', `${ICONS.eye}<span>GRAPHICS</span>`);
    const seg = h('div', 'dr-seg');
    const mkSeg = (q: Quality, text: string): HTMLButtonElement => {
      const b = h('button', '', text);
      b.type = 'button';
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.blur();
        events.emit({ type: 'uiClick' });
        this.apply({ quality: q });
        this.sync();
      });
      return b;
    };
    this.qHigh = mkSeg('high', 'HIGH');
    this.qLow = mkSeg('low', 'LOW');
    seg.append(this.qHigh, this.qLow);
    qRow.appendChild(seg);

    this.backBtn = button({
      cls: 'dr-o dr-wide',
      html: `${ICONS.back}<span>BACK</span>`,
      onClick: () => onBack(),
    });
    this.backBtn.style.marginTop = '.4em';

    panel.append(ribbon('SETTINGS', 'dr-t'), sfxRow, musRow, qRow, this.backBtn);
    wrap.appendChild(panel);
    this.el.append(dim, wrap);
  }

  override show(): void {
    this.sync();
    super.show();
  }

  private sync(): void {
    const s = progress.data.settings;
    this.sfx.value = String(Math.round(s.sfx * 100));
    this.music.value = String(Math.round(s.music * 100));
    this.paintRange(this.sfx, this.sfxVal);
    this.paintRange(this.music, this.musicVal);
    this.qHigh.classList.toggle('dr-sel', s.quality === 'high');
    this.qLow.classList.toggle('dr-sel', s.quality === 'low');
  }

  private paintRange(input: HTMLInputElement, val: HTMLSpanElement): void {
    input.style.setProperty('--p', `${input.value}%`);
    val.textContent = `${input.value}%`;
  }

  private apply(patch: Partial<Settings>): void {
    progress.setSettings(patch);
    this.notifyNow();
  }

  /** Slider drags fire many `input` events – tell the game at most every ~120 ms. */
  private notifySoon(): void {
    if (this.notifyTimer) return;
    this.notifyTimer = window.setTimeout(() => {
      this.notifyTimer = 0;
      this.onChanged();
    }, 120);
  }

  private notifyNow(): void {
    if (this.notifyTimer) {
      clearTimeout(this.notifyTimer);
      this.notifyTimer = 0;
    }
    this.onChanged();
  }
}
