import Phaser from 'phaser';
import { SpellId } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import type { Fire } from '../Fire.js';
import { spellLook } from '../spellLooks.js';
import { glowTexture, spikeTexture } from '../textures.js';

/** Over the players (10): it has to be seen that they were hit. */
const DEPTH = 13;
const CRYSTALS = 8;
const REACH = 38;
/** Chance per second of a flake falling off a chilled player. */
const FLAKES = 9;

/** Frost bursting from players as something cold hits them, and flakes coming off them while it slows them. From state, so the same for everybody. */
export class Chills {
  private readonly left = new Map<number, number>();

  constructor(private readonly scene: Phaser.Scene, private readonly fire: Fire) {}

  update(view: RenderView, frameMs: number): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const [id, { x, y, state }] of view.players) {
      const { slowTicks } = state, before = this.left.get(id) ?? 0;
      this.left.set(id, slowTicks);
      if (slowTicks > before) this.burst(x + w / 2, y + h / 2); // only a hit makes it go up
      else if (slowTicks > 0 && Math.random() < (FLAKES * frameMs) / 1000) this.fire.sparks(SpellId.IceSpikes, x + w / 2, y + h * Math.random(), 1, w * 0.6);
    }
    for (const id of this.left.keys()) if (!view.players.has(id)) this.left.delete(id);
  }

  /** A star of ice crystals shooting out, in a flash and a ring of frost. */
  private burst(x: number, y: number): void {
    const { scene } = this, { core, glow } = spellLook(SpellId.IceSpikes);
    const flash = scene.add.image(x, y, glowTexture(scene)).setTint(glow).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH).setDisplaySize(130, 130);
    scene.tweens.add({ targets: flash, alpha: 0, duration: 260, ease: 'Quad.easeOut', onComplete: () => flash.destroy() });
    const ring = scene.add.circle(x, y, 10).setStrokeStyle(2.5, core, 0.9).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH);
    scene.tweens.add({ targets: ring, radius: REACH, alpha: 0, duration: 300, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });

    const turn = Math.random() * Math.PI;
    for (let i = 0; i < CRYSTALS; i++) {
      const a = turn + (i / CRYSTALS) * Math.PI * 2, ux = Math.cos(a), uy = Math.sin(a), far = REACH * Phaser.Math.FloatBetween(0.7, 1.1);
      const crystal = scene.add.image(x + ux * 8, y + uy * 8, spikeTexture(scene)).setDepth(DEPTH)
        .setRotation(a - Math.PI / 2).setDisplaySize(8, 22); // the texture points down
      scene.tweens.add({ targets: crystal, x: x + ux * far, y: y + uy * far, duration: 340, ease: 'Cubic.easeOut' });
      scene.tweens.add({ targets: crystal, alpha: 0, duration: 340, ease: 'Cubic.easeIn', onComplete: () => crystal.destroy() });
    }
    this.fire.burst(SpellId.IceSpikes, x, y, REACH, 3, 10);
  }
}
