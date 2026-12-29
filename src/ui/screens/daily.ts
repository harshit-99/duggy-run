import { ICONS } from '../icons';
import { button, fmtInt, h } from '../dom';
import { Layer, ribbon } from './common';

/** Daily reward popup shown over the main menu. */
export class DailyPopup extends Layer {
  readonly claimBtn: HTMLButtonElement;
  private readonly amt: HTMLSpanElement;
  private readonly streak: HTMLParagraphElement;
  private readonly panel: HTMLDivElement;
  private busy = false;

  constructor(onClaim: (panel: HTMLElement) => void, onClose: () => void) {
    super('dr-daily-layer');
    const dim = h('div', 'dr-dim');
    const center = h('div', 'dr-center');
    this.panel = h('div', 'dr-panel dr-daily dr-popin');
    const gift = h('div', 'dr-gift', ICONS.gift);
    const amtRow = h('div', 'dr-amt dr-out', `${ICONS.coin}<span>+0</span>`);
    this.amt = amtRow.querySelector('span') as HTMLSpanElement;
    this.streak = h('p');
    this.claimBtn = button({
      cls: 'dr-g dr-big dr-pulse dr-shine dr-wide',
      html: `${ICONS.check}<span>CLAIM</span>`,
      onClick: () => {
        if (this.busy) return;
        this.busy = true;
        this.claimBtn.disabled = true;
        onClaim(this.panel);
      },
    });
    const later = button({ cls: 'dr-dk dr-sm', html: 'LATER', onClick: () => onClose() });
    later.style.marginTop = '.8em';
    this.panel.append(ribbon('DAILY REWARD!', 'dr-g'), gift, amtRow, this.streak, this.claimBtn, later);
    center.appendChild(this.panel);
    this.el.append(dim, center);
  }

  open(amount: number): void {
    this.busy = false;
    this.claimBtn.disabled = false;
    this.amt.textContent = `+${fmtInt(amount)}`;
    this.streak.textContent = 'Come back every day for more coins!';
    this.show();
  }
}
