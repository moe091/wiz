import { el } from './dom.js';

/** Big messages when you kill someone or die. Several at once stack, newest on top; each fades by itself. */
export class KillBanner {
  private readonly root = el('div', 'kill-banner');

  constructor(parent: HTMLElement) {
    parent.append(this.root);
  }

  killed(victim: string): void {
    this.show('kill', 'You killed', victim);
  }

  /** @param killer null when nobody gets the credit (crushed by a platform) */
  died(killer: string | null): void {
    if (killer === null) this.show('death', 'You died');
    else this.show('death', 'Killed by', killer);
  }

  dispose(): void {
    this.root.remove();
  }

  private show(kind: 'kill' | 'death', text: string, name?: string): void {
    const line = el('div', `kill-line ${kind}`, text, ...(name === undefined ? [] : [' ', el('b', '', name)]));
    line.addEventListener('animationend', () => line.remove());
    this.root.prepend(line);
  }
}
