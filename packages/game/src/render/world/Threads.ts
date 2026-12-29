import Phaser from 'phaser';
import type { FieldPose, RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import { spellLook } from '../spellLooks.js';

const PIECES = 14, SWAY = 5, ALPHA = 0.35;

/** A faint thread between a caster and what they channel, so that it is clear whose it is. */
export class Threads {
  private readonly lines: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene, depth: number) {
    this.lines = scene.add.graphics().setDepth(depth).setBlendMode(Phaser.BlendModes.ADD);
  }

  /** Call every frame, before drawing. */
  clear(): void {
    this.lines.clear();
  }

  /** @param least not if they are closer than this (px) */
  draw(pose: FieldPose, view: RenderView, timeMs: number, least = 0): void {
    const caster = view.players.get(pose.owner);
    if (!caster) return;
    const x0 = caster.x + toPx(view.playerConfig.width) / 2, y0 = caster.y + toPx(view.playerConfig.height) / 3, { glow } = spellLook(pose.spell);
    const dx = pose.x - x0, dy = pose.y - y0, d = Math.hypot(dx, dy) || 1;
    if (d < least) return;
    let px = x0, py = y0;
    for (let k = 1; k <= PIECES; k++) {
      const t = k / PIECES, by = Math.sin(t * d * 0.05 - timeMs / 60) * SWAY * Math.sin(t * Math.PI);
      const nx = x0 + dx * t - (dy / d) * by, ny = y0 + dy * t + (dx / d) * by;
      this.lines.lineStyle(1.8, glow, ALPHA).lineBetween(px, py, nx, ny);
      [px, py] = [nx, ny];
    }
  }
}
