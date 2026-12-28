import Phaser from 'phaser';
import { StatusId, SUBPX, TICK_RATE } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import { glowTexture, rayTexture } from '../textures.js';
import { statusStrength } from './PlayerBodies.js';

/** Players are at 10: most bars stream up behind them, a few in front. */
const BEHIND = 9, FRONT = 13;
/** Deeper than the red side's, so that it isn't taken for a colour of a side. */
const GLOW = 0xd0001a, BARS = [0xff2030, 0xe00018, 0xa00020];
/** Bars per second and player. */
const RATE = { behind: 42, front: 7 };
/** px */
const BAR = { width: 12, height: 78 }, HALO = { width: 165, height: 215 };
/** Share of a player's own movement that the bars go along with, so that running doesn't leave them behind. */
const FOLLOW = 0.85;

type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;

/**
 * Around players who heal from the damage they deal because they were hurt:
 * a flickering deep red glow with bars of light streaming upwards. Meant to be
 * seen from afar, as it tells opponents to back off. From state, so the same
 * for everybody.
 */
export class RageAuras {
  private readonly glows = new Map<number, Phaser.GameObjects.Image>();
  private readonly behind: Emitter;
  private readonly front: Emitter;
  /** Of the player whose bars are being emitted, px per second. */
  private vx = 0;
  private vy = 0;

  constructor(private readonly scene: Phaser.Scene) {
    this.behind = this.bars(BEHIND, 0.7);
    this.front = this.bars(FRONT, 0.35);
  }

  update(view: RenderView, frameMs: number, timeMs: number): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const [id, pose] of view.players) {
      const rage = statusStrength(pose, StatusId.Vengeful), x = pose.x + w / 2, y = pose.y + h / 2;
      this.glow(id, x, y, rage, timeMs);
      if (rage === 0) continue;
      this.vx = (pose.state.vx * TICK_RATE * FOLLOW) / SUBPX;
      this.vy = (pose.state.vy * TICK_RATE * FOLLOW) / SUBPX;
      const stream = (emitter: Emitter, perSecond: number, spread: number): void => {
        const n = (perSecond * rage * frameMs) / 1000, count = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
        for (let i = 0; i < count; i++) emitter.emitParticleAt(x + w * spread * (Math.random() - 0.5), y + h * (0.55 * Math.random() - 0.05));
      };
      stream(this.behind, RATE.behind, 3);
      stream(this.front, RATE.front, 2.4);
    }
    for (const id of this.glows.keys()) if (!view.players.has(id)) this.glow(id, 0, 0, 0, 0);
  }

  /** @param rage 0..1; without any it goes away */
  private glow(id: number, x: number, y: number, rage: number, timeMs: number): void {
    let image = this.glows.get(id);
    if (rage === 0) {
      image?.destroy();
      this.glows.delete(id);
      return;
    }
    if (!image) {
      image = this.scene.add.image(x, y, glowTexture(this.scene)).setTint(GLOW).setBlendMode(Phaser.BlendModes.ADD).setDepth(BEHIND);
      this.glows.set(id, image);
    }
    const flicker = 1 + 0.08 * Math.sin(timeMs / 45) + 0.05 * Math.sin(timeMs / 19);
    image.setPosition(x, y - 22).setDisplaySize(HALO.width * flicker, HALO.height * flicker).setAlpha(0.7 * rage);
  }

  private bars(depth: number, alpha: number): Emitter {
    const key = rayTexture(this.scene), { width, height } = this.scene.textures.getFrame(key);
    return this.scene.add.particles(0, 0, key, {
      emitting: false, maxAliveParticles: 600, blendMode: Phaser.BlendModes.ADD, color: BARS,
      lifespan: { min: 300, max: 560 },
      speedX: { onEmit: () => this.vx }, speedY: { onEmit: () => this.vy - Phaser.Math.Between(130, 300) },
      scaleX: { start: BAR.width / width, end: (BAR.width * 0.3) / width },
      scaleY: { start: (BAR.height * 0.6) / height, end: (BAR.height * 1.25) / height },
      alpha: { start: alpha, end: 0, ease: 'Quad.easeIn' },
    }).setDepth(depth);
  }
}
