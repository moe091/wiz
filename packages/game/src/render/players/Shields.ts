import Phaser from 'phaser';
import { StatusId, statusOf } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import { bubbleTexture } from '../textures.js';
import { isDead } from './PlayerBodies.js';

/** In front of the players, who are drawn at 10. */
const DEPTH = 12;
const COLOR = 0xcfefff;
/** px: all of a player fits in. */
const SIZE = 74;
/** Ticks. */
const FADE = 5, FLASH = 10;
/** ms */
const POP = 170;

/** A bubble around players who can't be hurt. It flashes when it stops something, and pops when it is over. From state, so the same for everybody. */
export class Shields {
  private readonly bubbles = new Map<number, Phaser.GameObjects.Image>();

  constructor(private readonly scene: Phaser.Scene) {}

  update(view: RenderView, timeMs: number): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const [id, { x, y, state, tick }] of view.players) {
      const left = isDead(state) ? 0 : (statusOf(state, StatusId.Immune)?.until ?? 0) - tick;
      let bubble = this.bubbles.get(id);
      if (left <= 0) {
        if (bubble) this.pop(id, bubble);
        continue;
      }
      if (!bubble) this.bubbles.set(id, (bubble = this.scene.add.image(0, 0, bubbleTexture(this.scene)).setTint(COLOR).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH)));
      const flash = state.blockedTick < 0 ? 0 : Math.max(0, 1 - Math.max(0, tick - state.blockedTick) / FLASH);
      const size = SIZE * (1 + 0.03 * Math.sin(timeMs / 40) + 0.16 * flash);
      bubble.setPosition(x + w / 2, y + h / 2).setDisplaySize(size, size).setAlpha(Math.min(1, left / FADE) * (0.75 + 0.25 * flash));
    }
    for (const [id, bubble] of this.bubbles) if (!view.players.has(id)) this.pop(id, bubble);
  }

  private pop(id: number, bubble: Phaser.GameObjects.Image): void {
    this.bubbles.delete(id);
    bubble.setAlpha(0.5);
    this.scene.tweens.add({ targets: bubble, scale: bubble.scale * 1.35, alpha: 0, duration: POP, ease: 'Quad.easeOut', onComplete: () => bubble.destroy() });
  }
}
