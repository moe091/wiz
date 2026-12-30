import Phaser from 'phaser';
import type { SimEvent } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import { CHARGE } from '../spellLooks.js';
import { glowTexture, sparkTexture, waveTexture } from '../textures.js';

/** In front of the players, who are drawn at 10, and of explosions. */
const DEPTH = 13;
const PURPLE = CHARGE.glow, WHITE = 0xffffff;
/** Rings of light: when they set off (ms), how far across they get (px), how long that takes (ms). */
const RINGS = [
  { delay: 0, size: 230, ms: 300, color: WHITE, alpha: 0.95 },
  { delay: 50, size: 290, ms: 360, color: PURPLE, alpha: 1 },
];
const START = 36, FLASH = { size: 130, ms: 160 }, SPARKS = 14;
const LONGEST = Math.max(...RINGS.map((r) => r.delay + r.ms));

interface Burst {
  readonly player: number;
  readonly rings: readonly Phaser.GameObjects.Image[];
  readonly flash: Phaser.GameObjects.Image;
  age: number;
}

/**
 * Rings of light bursting out of a player who has just destroyed a projectile:
 * something protected them. For everybody, and above all for whoever threw it,
 * who may have seen it explode (EffectsRenderer takes that away).
 */
export class Parries {
  private bursts: Burst[] = [];
  private readonly sparks: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(private readonly scene: Phaser.Scene) {
    const key = sparkTexture(scene), px = scene.textures.getFrame(key).width;
    this.sparks = scene.add.particles(0, 0, key, {
      emitting: false, maxAliveParticles: 200, blendMode: Phaser.BlendModes.ADD, color: [WHITE, CHARGE.core, PURPLE],
      lifespan: { min: 220, max: 420 }, speed: { min: 180, max: 420 }, scale: { start: 14 / px, end: 0 }, alpha: { start: 1, end: 0 },
    }).setDepth(DEPTH);
  }

  update(view: RenderView, frameMs: number, events: readonly SimEvent[]): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const e of events) {
      const pose = e.type === 'parry' ? view.players.get(e.player) : undefined;
      if (!pose) continue;
      this.sparks.emitParticleAt(pose.x + w / 2, pose.y + h / 2, SPARKS);
      const image = (key: string, tint: number): Phaser.GameObjects.Image => this.scene.add.image(0, 0, key).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH).setVisible(false);
      this.bursts.push({ player: e.player, rings: RINGS.map((r) => image(waveTexture(this.scene), r.color)), flash: image(glowTexture(this.scene), PURPLE), age: 0 });
    }
    this.bursts = this.bursts.filter((b) => {
      const pose = view.players.get(b.player);
      if (b.age >= LONGEST || !pose) {
        for (const o of [...b.rings, b.flash]) o.destroy();
        return false;
      }
      const x = pose.x + w / 2, y = pose.y + h / 2;
      RINGS.forEach((r, i) => {
        const t = (b.age - r.delay) / r.ms, out = 1 - (1 - t) ** 3; // quick at first
        const size = START + (r.size - START) * out;
        b.rings[i]!.setVisible(t >= 0 && t < 1).setPosition(x, y).setDisplaySize(size, size).setAlpha(r.alpha * (1 - t));
      });
      const left = 1 - b.age / FLASH.ms;
      b.flash.setVisible(left > 0).setPosition(x, y).setDisplaySize(FLASH.size, FLASH.size).setAlpha(Math.max(0, left) * 0.7);
      b.age += frameMs;
      return true;
    });
  }
}
