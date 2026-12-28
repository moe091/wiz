import { TICK_RATE } from '@wiz/sim';
import type { ShrineView } from '../core/RenderView.js';
import { SHRINE_CSS, sideCss } from '../core/modes.js';
import { el } from './dom.js';
import { shrineFill } from './format.js';
import { shrineCloseTo } from '../core/shrine.js';
import { ICONS } from './icons.js';

/** Where to point the player to the shrine, on the page. */
export interface ShrinePointer {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

/**
 * Below the score: the shrine that counts, and when it opens or how far it is
 * to being claimed. Between two sides that is a bar that fills from the middle
 * towards one of them, with the number of players each has inside at its ends.
 * Plus an arrow at the edge of the screen while the shrine is out of sight.
 */
export class ShrineUi {
  private readonly icon = el('div', 'shrine-icon');
  private readonly title = el('b');
  private readonly text = el('span');
  private readonly fill = el('div', 'shrine-fill');
  private readonly bar = el('div', 'shrine-bar', this.fill);
  private readonly left = el('div', 'shrine-inside');
  private readonly right = el('div', 'shrine-inside');
  private readonly row = el('div', 'shrine-row', this.left, this.bar, this.right);
  private readonly root = el('div', 'shrine', this.icon, this.row, el('div', 'shrine-line', this.title, this.text));
  private readonly head = el('div', 'shrine-arrow-head');
  private readonly label = el('div', 'shrine-arrow-label');
  private readonly arrow = el('div', 'shrine-arrow', this.head, this.label);
  private shown = '';

  constructor(parent: HTMLElement) {
    this.icon.innerHTML = ICONS.shrine;
    this.root.hidden = this.arrow.hidden = true;
    parent.append(this.root, this.arrow);
  }

  /**
   * @param shrine null when there is none, or nothing is being played
   * @param sides how many sides play
   */
  update(shrine: ShrineView | null, name: string, sides: number, pointer: ShrinePointer | null): void {
    this.arrow.hidden = !shrine || !pointer;
    if (pointer) {
      this.arrow.style.transform = `translate(${pointer.x.toFixed(1)}px, ${pointer.y.toFixed(1)}px)`;
      this.head.style.transform = `rotate(${pointer.angle.toFixed(3)}rad)`;
    }
    const seconds = shrine ? Math.ceil(shrine.state.opensIn / TICK_RATE) : 0;
    const key = JSON.stringify([name, seconds, sides, shrine?.inside, shrine?.progress, shrine?.state.side]);
    if (key === this.shown) return;
    this.shown = key;
    this.root.hidden = !shrine;
    if (!shrine) return;
    const { progress, inside, state: { side } } = shrine, open = seconds === 0, close = shrineCloseTo(side, progress);
    const color = close >= 0 ? sideCss(close) : SHRINE_CSS;
    this.root.style.setProperty('--shrine', color);
    this.arrow.style.setProperty('--shrine', color);
    this.root.classList.toggle('waiting', !open);
    this.root.classList.toggle('close', close >= 0);
    this.title.textContent = name;
    this.text.textContent = open ? '' : `opens in ${seconds}`;
    this.label.textContent = open ? name : `${name} ${this.text.textContent}`;

    const duel = sides <= 2, { from, width } = shrineFill(side, progress, sides);
    this.bar.classList.toggle('duel', duel);
    this.fill.style.left = `${from}%`;
    this.fill.style.width = `${width}%`;
    this.fill.style.background = side >= 0 ? sideCss(side) : '';
    const counts = (of: readonly number[]): HTMLElement[] => of.map((s) => {
      const e = el('span', '', String(inside[s] ?? 0));
      e.style.color = sideCss(s);
      e.style.opacity = inside[s] ? '1' : '0.45';
      return e;
    });
    this.left.replaceChildren(...counts(duel ? [1] : []));
    this.right.replaceChildren(...counts(duel ? [0] : Array.from({ length: sides }, (_, s) => s)));
  }

  dispose(): void {
    this.root.remove();
    this.arrow.remove();
  }
}
