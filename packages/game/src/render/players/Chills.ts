import Phaser from 'phaser';
import { SpellId, StatusId, statusOf } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import type { Fire } from '../Fire.js';
import { spellLook } from '../spellLooks.js';
import { glowTexture, spikeTexture } from '../textures.js';
import { isDead, statusStrength } from './PlayerBodies.js';

/** Over the players (10): it has to be seen that they were hit. */
const DEPTH = 13, BEHIND = 9;
const CRYSTALS = 8, CHUNKS = 14;
const REACH = 38;
/** Per second and chilled player: flakes and puffs of cold mist coming off them. */
const FLAKES = 16, PUFFS = 26;
/** Paler than any side, so that it reads as frost on all of them. */
const MIST = [0xeafcff, 0xbdf0ff, 0x8fdcff];
/** Icicles hanging in the air around a chilled player: how many, how far out (px) and how fast they circle (radians per ms). */
const SHARDS = 5, ORBIT = 27, SPIN = 0.0022;

interface Aura {
  readonly glow: Phaser.GameObjects.Image;
  readonly shards: readonly Phaser.GameObjects.Image[];
}

/**
 * Frost bursting from players as something cold hits them, and while they are
 * frozen an icy glow, mist and icicles circling them. Their own colour stays:
 * it says whose side they are on. From state, so the same for everybody.
 */
export class Chills {
  /** When each player's freeze ends, as last seen, and at which tick that was. */
  private readonly seen = new Map<number, { readonly until: number; readonly tick: number }>();

  private readonly auras = new Map<number, Aura>();
  private readonly mist: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(private readonly scene: Phaser.Scene, private readonly fire: Fire) {
    const glow = glowTexture(scene), px = scene.textures.getFrame(glow).width;
    this.mist = scene.add.particles(0, 0, glow, {
      emitting: false, maxAliveParticles: 400, color: MIST, lifespan: { min: 500, max: 1000 },
      speedX: { min: -16, max: 16 }, speedY: { min: -55, max: -20 },
      scale: { start: 20 / px, end: 52 / px }, alpha: { start: 0.55, end: 0 },
    }).setDepth(DEPTH);
  }

  update(view: RenderView, frameMs: number, timeMs: number): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const [id, pose] of view.players) {
      const { x, y, tick } = pose, until = statusOf(pose.state, StatusId.Frozen)?.until ?? 0, before = this.seen.get(id);
      if (until > (before?.until ?? 0)) this.burst(x + w / 2, y + h / 2); // only a hit puts it off
      // Over before its time: broken by a hit. The next round starts at tick 0.
      else if (until === 0 && before && tick >= before.tick && before.until > tick + 1 && !isDead(pose.state)) this.shatter(x + w / 2, y + h / 2);
      this.seen.set(id, { until, tick });
      const cold = statusStrength(pose, StatusId.Frozen);
      this.aura(id, x + w / 2, y + h / 2, cold, timeMs);
      if (cold === 0) continue;
      const often = (perSecond: number): boolean => Math.random() < (perSecond * cold * frameMs) / 1000;
      if (often(FLAKES)) this.fire.sparks(SpellId.Icicles, x + w / 2, y + h * Math.random(), 1, w * 0.8);
      if (often(PUFFS)) this.mist.emitParticleAt(x + w * (Math.random() * 1.6 - 0.3), y + h * (0.3 + 0.7 * Math.random()));
    }
    for (const id of this.seen.keys()) {
      if (view.players.has(id)) continue;
      this.seen.delete(id);
      this.aura(id, 0, 0, 0, 0);
    }
  }

  /** @param cold 0..1; without any it goes away */
  private aura(id: number, x: number, y: number, cold: number, timeMs: number): void {
    let a = this.auras.get(id);
    if (cold === 0) {
      if (a) for (const image of [a.glow, ...a.shards]) image.destroy();
      this.auras.delete(id);
      return;
    }
    const { scene } = this;
    if (!a) {
      const glow = scene.add.image(x, y, glowTexture(scene)).setTint(MIST[2]!).setBlendMode(Phaser.BlendModes.ADD).setDepth(BEHIND).setDisplaySize(150, 150);
      const shards = Array.from({ length: SHARDS }, () => scene.add.image(x, y, spikeTexture(scene)).setDisplaySize(8, 20));
      this.auras.set(id, (a = { glow, shards }));
    }
    a.glow.setPosition(x, y).setAlpha(0.9 * cold);
    a.shards.forEach((shard, i) => {
      const angle = timeMs * SPIN + (i / SHARDS) * Math.PI * 2, front = Math.sin(angle) > 0;
      // A flat circle seen from the side: half the time behind the player.
      shard.setPosition(x + Math.cos(angle) * ORBIT, y + 4 + Math.sin(angle) * 9).setDepth(front ? DEPTH : BEHIND).setAlpha(cold * (front ? 1 : 0.6));
    });
  }

  /** The ice around someone breaks: chunks of it fly off and fall. */
  private shatter(x: number, y: number): void {
    const { scene } = this;
    this.burst(x, y);
    for (let i = 0; i < CHUNKS; i++) {
      const a = Math.random() * Math.PI * 2, far = REACH * Phaser.Math.FloatBetween(1.2, 2.4), size = Phaser.Math.FloatBetween(0.6, 1.3), ms = Phaser.Math.Between(420, 680);
      const chunk = scene.add.image(x, y, spikeTexture(scene)).setDepth(DEPTH).setRotation(a).setDisplaySize(11 * size, 24 * size);
      const land = y + Math.sin(a) * far * 0.6 + 46;
      scene.tweens.add({ targets: chunk, x: x + Math.cos(a) * far, angle: `+=${Phaser.Math.Between(-420, 420)}`, duration: ms, ease: 'Quad.easeOut' });
      scene.tweens.add({ targets: chunk, y: land, duration: ms, ease: 'Back.easeIn' });
      scene.tweens.add({ targets: chunk, alpha: 0, duration: ms, ease: 'Quint.easeIn', onComplete: () => chunk.destroy() });
    }
  }

  /** A star of ice crystals shooting out, in a flash and a ring of frost. */
  private burst(x: number, y: number): void {
    const { scene } = this, { core, glow } = spellLook(SpellId.Icicles);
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
    this.fire.burst(SpellId.Icicles, x, y, REACH, 3, 10);
  }
}
