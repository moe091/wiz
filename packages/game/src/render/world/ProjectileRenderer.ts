import Phaser from 'phaser';
import type { RenderView } from '../../core/RenderView.js';
import { spellLook } from '../spellLooks.js';

/** Spell projectiles. Drawn as flickering circles in the spell's colours until they get art. */
export class ProjectileRenderer {
  private readonly g: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(12);
  }

  update(view: RenderView, timeMs: number): void {
    const g = this.g.clear();
    for (const q of view.projectiles) {
      const r = q.size / 2, { core, glow } = spellLook(q.state.spell);
      const flicker = 1 + 0.12 * Math.sin(timeMs / 40 + q.state.spawnTick);
      g.fillStyle(glow, 0.35);
      g.fillCircle(q.x, q.y, r * 1.6 * flicker);
      g.fillStyle(glow, 0.9);
      g.fillCircle(q.x, q.y, r);
      g.fillStyle(core, 1);
      g.fillCircle(q.x - q.state.vx / 512, q.y - q.state.vy / 512, r * 0.55);
    }
  }
}
