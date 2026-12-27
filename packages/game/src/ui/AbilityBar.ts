import { el } from './dom.js';
import { coolingPct } from './format.js';

/** One ability on cooldown, for one local player. */
export interface Cooldown {
  readonly icon: keyof typeof ICONS;
  /** Time left and the full cooldown, in the same unit. */
  readonly left: number;
  readonly total: number;
  /** Time left in whole seconds, rounded up: 0 only when ready. */
  readonly seconds: number;
  /** CSS colour it glows in when ready. */
  readonly color: string;
}

const icon = (paths: string): string =>
  `<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const ICONS = {
  /** A chevron with speed lines. */
  dash: icon(`<path stroke-width="4.5" d="M19 13l11 11-11 11"/><path stroke-width="4.5" d="M29 13l11 11-11 11"/>
  <path stroke-width="3" opacity=".75" d="M8 18h9M5 24h14M8 30h9"/>`),
  /** Icicles under a drawn line. */
  spikes: icon(`<path stroke-width="3" opacity=".75" d="M6 15c8-8 14 5 21-1s10-3 15-1"/>
    <path fill="currentColor" stroke-width="2" d="M8 21h7l-3.5 14zM20.500 20h7l-3.5 21zM33 20h7l-3.5 15z"/>`),
} as const;

interface Icon {
  readonly root: HTMLElement;
  readonly name: Cooldown['icon'];
  readonly seconds: HTMLElement;
  shown: string;
}

/**
 * Icons at the bottom of the screen for abilities with a real cooldown: dark while
 * cooling down with the seconds left on top, lighting up from the bottom,
 * glowing once it is ready.
 */
export class AbilityBar {
  private readonly root = el('div', 'ability-bar');
  private readonly icons: Icon[] = [];

  constructor(parent: HTMLElement) {
    parent.append(this.root);
  }

  /** Call each frame. The page is only touched when something changed. */
  update(abilities: readonly Cooldown[]): void {
    if (this.icons.length !== abilities.length || this.icons.some((icon, i) => icon.name !== abilities[i]!.icon)) {
      for (const icon of this.icons.splice(0)) icon.root.remove();
      for (const a of abilities) this.icons.push(this.add(a.icon));
    }
    abilities.forEach((d, i) => {
      const icon = this.icons[i]!, cooling = coolingPct(d.left, d.total), key = `${cooling} ${d.seconds} ${d.color}`;
      if (icon.shown === key) return;
      icon.shown = key;
      icon.root.style.setProperty('--cooling', `${cooling}%`);
      icon.root.style.setProperty('--glow', d.color);
      icon.seconds.textContent = d.seconds > 0 ? String(d.seconds) : '';
      icon.root.classList.toggle('ready', cooling === 0);
    });
  }

  dispose(): void {
    this.root.remove();
  }

  private add(name: Cooldown['icon']): Icon {
    const root = el('div', 'ability');
    root.innerHTML = ICONS[name];
    const seconds = el('div', 'ability-seconds');
    root.append(el('div', 'ability-shade'), seconds);
    this.root.append(root);
    return { root, name, seconds, shown: '' };
  }
}
