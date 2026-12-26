import { el } from './dom.js';
import { coolingPct } from './format.js';

/** One ability on cooldown, for one local player. */
export interface Cooldown {
  /** Time left and the full cooldown, in the same unit. */
  readonly left: number;
  readonly total: number;
  /** CSS colour it glows in when ready. */
  readonly color: string;
}

/** A chevron with speed lines. */
const DASH_ICON = `<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
  <path stroke-width="4.5" d="M19 13l11 11-11 11"/><path stroke-width="4.5" d="M29 13l11 11-11 11"/>
  <path stroke-width="3" opacity=".75" d="M8 18h9M5 24h14M8 30h9"/></svg>`;

interface Icon {
  readonly root: HTMLElement;
  shown: string;
}

/**
 * The dash icon at the bottom of the screen, one per local player: dark while
 * cooling down, lighting up from the bottom, glowing once it is ready.
 */
export class AbilityBar {
  private readonly root = el('div', 'ability-bar');
  private readonly icons: Icon[] = [];

  constructor(parent: HTMLElement) {
    parent.append(this.root);
  }

  /** Call each frame. The page is only touched when something changed. */
  update(dashes: readonly Cooldown[]): void {
    while (this.icons.length < dashes.length) this.icons.push(this.add());
    while (this.icons.length > dashes.length) this.icons.pop()!.root.remove();
    dashes.forEach((d, i) => {
      const icon = this.icons[i]!, cooling = coolingPct(d.left, d.total), key = `${cooling} ${d.color}`;
      if (icon.shown === key) return;
      icon.shown = key;
      icon.root.style.setProperty('--cooling', `${cooling}%`);
      icon.root.style.setProperty('--glow', d.color);
      icon.root.classList.toggle('ready', cooling === 0);
    });
  }

  dispose(): void {
    this.root.remove();
  }

  private add(): Icon {
    const root = el('div', 'ability');
    root.innerHTML = DASH_ICON;
    root.append(el('div', 'ability-shade'));
    this.root.append(root);
    return { root, shown: '' };
  }
}
