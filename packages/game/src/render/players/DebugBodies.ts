import Phaser from 'phaser';
import type { RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import { CHILL_COLOR, chill, isDead, playerColor, spawnBlink, type PlayerBodies } from './PlayerBodies.js';

const COLORS = { dash: 0xffffff, levitate: 0xa3be8c };

/** Players as their exact hitbox: a coloured box with an eye on the facing side. */
export class DebugBodies implements PlayerBodies {
  private readonly g: Phaser.GameObjects.Graphics;
  height = 0;

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(10);
  }

  copy(): null {
    return null; // debug graphics stay plain
  }

  update(view: RenderView, timeMs: number): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    this.height = h;
    const g = this.g.clear();
    for (const { x, y, state: p } of view.players.values()) {
      if (isDead(p)) continue;
      g.fillStyle(playerColor(p), spawnBlink(p, timeMs));
      g.fillRect(x, y, w, h);
      if (p.slowTicks > 0) g.fillStyle(CHILL_COLOR, 0.7 * chill(p)).fillRect(x, y, w, h);
      if (p.dashTicks > 0 || p.levitating) {
        g.lineStyle(2, p.dashTicks > 0 ? COLORS.dash : COLORS.levitate, 0.9);
        g.strokeRect(x - 1, y - 1, w + 2, h + 2);
      }
      g.fillStyle(0xffffff, 0.9);
      g.fillRect(p.facing > 0 ? x + w - 6 : x + 2, y + 7, 4, 4);
    }
  }
}
