import { el } from './dom.js';
import { coolingPct } from './format.js';
import { ICONS } from './icons.js';

/** What to press: a mouse button, or what is written on a key. */
export type AbilityKey = { readonly mouse: keyof typeof MOUSE_ICONS } | { readonly key: string };

const MOUSE_ICONS = { left: 'mouseLeft', middle: 'mouseMiddle', right: 'mouseRight', back: 'mouseBack', forward: 'mouseForward' } as const;

/** One place in the bar. */
export interface Ability {
  /** Null: nothing in this slot. */
  readonly icon: keyof typeof ICONS | null;
  /** The movement ability, drawn larger than spells. */
  readonly main: boolean;
  /** Time left and the full cooldown, in the same unit. Always 0 left for what comes back too soon to wait for. */
  readonly left: number;
  readonly total: number;
  /** Time left in whole seconds, rounded up: 0 only when ready. */
  readonly seconds: number;
  /** CSS colour it glows in when ready. */
  readonly color: string;
  /** What to press for it, any of these. Shown below each other. */
  readonly hints: readonly AbilityKey[];
}

interface Place {
  readonly root: HTMLElement;
  readonly disc: HTMLElement;
  readonly seconds: HTMLElement;
  /** What it was built for. */
  readonly key: string;
  shown: string;
}

const keyOf = ({ icon, main, hints }: Ability): string => JSON.stringify([icon, main, hints]);

/**
 * The movement ability and the spell slots at the bottom of the screen, with
 * the key for each. Dark while cooling down with the seconds left on top,
 * lighting up from the bottom, glowing once it is ready.
 */
export class AbilityBar {
  private readonly root = el('div', 'ability-bar');
  private readonly places: Place[] = [];

  constructor(parent: HTMLElement) {
    parent.append(this.root);
  }

  /** Call each frame. The page is only touched when something changed. */
  update(abilities: readonly Ability[]): void {
    if (this.places.length !== abilities.length || this.places.some((place, i) => place.key !== keyOf(abilities[i]!))) {
      for (const place of this.places.splice(0)) place.root.remove();
      for (const a of abilities) this.places.push(this.add(a));
    }
    abilities.forEach((a, i) => {
      if (!a.icon) return;
      const place = this.places[i]!, cooling = coolingPct(a.left, a.total), key = `${cooling} ${a.seconds} ${a.color}`;
      if (place.shown === key) return;
      place.shown = key;
      place.disc.style.setProperty('--cooling', `${cooling}%`);
      place.disc.style.setProperty('--glow', a.color);
      place.seconds.textContent = a.seconds > 0 ? String(a.seconds) : '';
      place.disc.classList.toggle('ready', cooling === 0);
    });
  }

  dispose(): void {
    this.root.remove();
  }

  private add(a: Ability): Place {
    const disc = el('div', a.icon ? 'ability' : 'ability empty'), seconds = el('div', 'ability-seconds');
    if (a.icon) disc.innerHTML = ICONS[a.icon];
    disc.append(el('div', 'ability-shade'), seconds);
    const root = el('div', a.main ? 'ability-place main' : 'ability-place', disc, el('div', 'ability-keys', ...a.hints.map(keyLabel)));
    this.root.append(root);
    return { root, disc, seconds, key: keyOf(a), shown: '' };
  }
}

function keyLabel(hint: AbilityKey): HTMLElement {
  if ('key' in hint) return el('div', 'ability-key', el('kbd', '', hint.key));
  const mouse = el('div', 'ability-key');
  mouse.innerHTML = ICONS[MOUSE_ICONS[hint.mouse]];
  mouse.title = `${hint.mouse} mouse button`;
  return mouse;
}
