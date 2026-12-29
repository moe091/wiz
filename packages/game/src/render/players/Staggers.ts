import Phaser from 'phaser';
import { StatusId } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import { sparkTexture } from '../textures.js';
import { statusStrength } from './PlayerBodies.js';

/** Players are drawn at 10. */
const DEPTH = 13, BEHIND = 9;
const COLOR = 0x9fd0ff;
/** Sparks circling over the head: how many, how wide (px), rounds per ms. */
const RING = { count: 4, width: 17, height: 5, speed: 0.013, size: 11 };

/** Sparks circling over the heads of those who have been stopped dead and can't move. */
export class Staggers {
  private readonly rings = new Map<number, readonly Phaser.GameObjects.Image[]>();

  constructor(private readonly scene: Phaser.Scene) {}

  update(view: RenderView, timeMs: number): void {
    const w = toPx(view.playerConfig.width);
    for (const [id, pose] of view.players) {
      const staggered = statusStrength(pose, StatusId.Staggered) > 0;
      let ring = this.rings.get(id);
      if (!staggered) {
        if (ring) this.remove(id, ring);
        continue;
      }
      if (!ring) this.rings.set(id, (ring = Array.from({ length: RING.count }, () => this.scene.add.image(0, 0, sparkTexture(this.scene)).setTint(COLOR).setBlendMode(Phaser.BlendModes.ADD))));
      ring.forEach((spark, i) => {
        const a = timeMs * RING.speed + (i / RING.count) * Math.PI * 2, front = Math.sin(a);
        spark.setPosition(pose.x + w / 2 + Math.cos(a) * RING.width, pose.y - 3 + front * RING.height).setDepth(front > 0 ? DEPTH : BEHIND)
          .setDisplaySize(RING.size * (1 + 0.25 * front), RING.size * (1 + 0.25 * front));
      });
    }
    for (const [id, ring] of this.rings) if (!view.players.has(id)) this.remove(id, ring);
  }

  private remove(id: number, ring: readonly Phaser.GameObjects.Image[]): void {
    for (const spark of ring) spark.destroy();
    this.rings.delete(id);
  }
}
