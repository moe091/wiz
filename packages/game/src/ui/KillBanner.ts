import { el } from './dom.js';

/** Big messages when you kill someone or die, and about shrines; while you are dead, how long that lasts. Several at once stack, newest on top; each fades by itself. */
export class KillBanner {
  private readonly root = el('div', 'kill-banner');

  private readonly back = el('div', 'respawn-timer');

  constructor(parent: HTMLElement) {
    this.back.hidden = true;
    parent.append(this.root, this.back);
  }

  killed(victim: string): void {
    this.show('kill', 'You killed', victim);
  }

  /** @param killer null when nobody gets the credit (crushed by a platform) */
  died(killer: string | null): void {
    if (killer === null) this.show('death', 'You died');
    else this.show('death', 'Killed by', killer);
  }

  /** @param color CSS colour */
  announce(text: string, color = ''): void {
    this.show('event', text).style.color = color;
  }

  /** @param seconds until the player is back, or null while alive */
  respawning(seconds: number | null): void {
    this.back.hidden = seconds === null;
    const text = `Back in ${seconds}`;
    if (seconds !== null && this.back.textContent !== text) this.back.textContent = text;
  }

  dispose(): void {
    this.back.remove();
    this.root.remove();
  }

  private show(kind: 'kill' | 'death' | 'event', text: string, name?: string): HTMLElement {
    const line = el('div', `kill-line ${kind}`, text, ...(name === undefined ? [] : [' ', el('b', '', name)]));
    line.addEventListener('animationend', () => line.remove());
    this.root.prepend(line);
    return line;
  }
}
