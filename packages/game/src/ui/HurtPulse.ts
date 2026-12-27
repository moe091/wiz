import { el } from './dom.js';
import { fadeHurt, hurtBy } from './format.js';

/** A red glow around the edge of the screen when you take damage: stronger the more it was, gone in about half a second. */
export class HurtPulse {
  private readonly root = el('div', 'hurt-pulse');
  private level = 0;

  constructor(parent: HTMLElement) {
    parent.prepend(this.root); // under the rest of the UI
  }

  /** Call each frame with the damage taken in it, as a share of full health (0..1). */
  update(damage: number, frameMs: number): void {
    const before = this.level;
    this.level = hurtBy(fadeHurt(before, frameMs), damage);
    if (this.level !== before) this.root.style.opacity = this.level.toFixed(3);
  }

  dispose(): void {
    this.root.remove();
  }
}
