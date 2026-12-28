import { el } from './dom.js';
import { coolingPct } from './format.js';
import { ICONS } from './icons.js';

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
