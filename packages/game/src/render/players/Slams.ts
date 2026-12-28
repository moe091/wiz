import Phaser from 'phaser';
import { SPELL_SLOTS, SpellKind, type SpellDef } from '@wiz/sim';
import type { PlayerPose, RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import { glowTexture, rayTexture, rockTexture, vTexture, waveTexture } from '../textures.js';
import { isDead } from './PlayerBodies.js';

/** Players are drawn at 10. */
const DEPTH = { behind: 9, front: 11 };
const WHITE = 0xffffff, PALE = 0xd3dcf5;
/** Streaks per second above someone slamming. */
const STREAKS = 200;
/** ms */
const WAVE = { grow: 200, fade: 380, flash: 160 };
const ROCKS = 45;
/** Beams of light that show how high the shockwave reaches. */
const BEAMS = 34;

/**
 * Slams: a white V under the caster on the way down, a shockwave and bits of
 * rock where they land. Read from the players' state and never from events,
 * so that the wave opens under the caster's feet wherever they are drawn:
 * other players are shown a little in the past.
 */
export class Slams {
  private readonly vs = new Map<number, Phaser.GameObjects.Image>();
  /** The latest slam of each player that has been dealt with, by the tick it began. */
  private readonly seen = new Map<number, number>();
  private readonly streaks: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly rocks: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(private readonly scene: Phaser.Scene) {
    const ray = rayTexture(scene), { width, height } = scene.textures.getFrame(ray);
    this.streaks = scene.add.particles(0, 0, ray, {
      emitting: false, maxAliveParticles: 400, blendMode: Phaser.BlendModes.ADD, tint: PALE, lifespan: { min: 120, max: 240 }, speed: 0,
      scaleX: { start: 5 / width, end: 0 }, scaleY: { start: 130 / height, end: 60 / height }, alpha: { start: 0.55, end: 0 },
    }).setDepth(DEPTH.behind);
    const rock = rockTexture(scene), size = scene.textures.getFrame(rock).width;
    this.rocks = scene.add.particles(0, 0, rock, {
      emitting: false, maxAliveParticles: 300, lifespan: { min: 380, max: 720 }, angle: { min: -155, max: -25 }, speed: { min: 140, max: 360 }, gravityY: 720,
      rotate: { start: 0, end: 400 }, scale: { start: 17 / size, end: 6 / size, random: true }, alpha: { start: 1, end: 0, ease: 'Quint.easeIn' },
    }).setDepth(DEPTH.front);
  }

  /** Call after the bodies have been updated. */
  update(view: RenderView, frameMs: number, timeMs: number): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const [id, pose] of view.players) {
      const { slamTick, slamSlot } = pose.state, falling = slamSlot >= 0 && !isDead(pose.state);
      const def = SPELL_SLOTS.map((s) => view.spellOf(pose.state, pose.state[s.spell])).find((d) => d?.kind === SpellKind.Slam);
      this.drawV(id, pose, w, h, falling ? def : undefined, timeMs);
      if (falling) {
        const n = (STREAKS * frameMs) / 1000, wide = toPx(def?.size ?? 0) * 0.9;
        for (let i = Math.floor(n + Math.random()); i > 0; i--) this.streaks.emitParticleAt(pose.x + w / 2 + wide * (Math.random() - 0.5), pose.y - Math.random() * 60);
        continue;
      }
      const before = this.seen.get(id);
      this.seen.set(id, slamTick);
      if (before === undefined || before === slamTick || slamTick < 0 || isDead(pose.state)) continue;
      if (def) this.land(pose.x + w / 2, pose.y + h, toPx(def.splashRadius), toPx(def.splashHeight));
    }
    for (const [id, v] of this.vs) {
      if (view.players.has(id)) continue;
      v.destroy();
      this.vs.delete(id);
    }
    for (const id of this.seen.keys()) if (!view.players.has(id)) this.seen.delete(id);
  }

  /** The V is as big as what it hits; the glow around it reaches further. */
  private drawV(id: number, pose: PlayerPose, w: number, h: number, def: SpellDef | undefined, timeMs: number): void {
    let v = this.vs.get(id);
    if (!def) {
      v?.setVisible(false);
      return;
    }
    if (!v) this.vs.set(id, (v = this.scene.add.image(0, 0, vTexture(this.scene)).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.front).setOrigin(0.5, 0.875)));
    const pulse = 1 + 0.06 * Math.sin(timeMs / 22);
    v.setVisible(true).setPosition(pose.x + w / 2, pose.y + h + 12).setDisplaySize(toPx(def.size) * 1.31 * pulse, (h + toPx(def.tail)) * 1.15).setAlpha(0.95);
  }

  /** @param r how far the shockwave reaches to either side, @param up and how high (px) */
  private land(x: number, y: number, r: number, up: number): void {
    /** One additive layer: grows from a point to its full size, then is gone. */
    const layer = (key: string, tint: number, width: number, height: number, alpha: number, ms: number, depth: number): void => {
      const image = this.scene.add.image(x, y, key).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setAlpha(alpha).setDepth(depth).setDisplaySize(width * 0.2, height * 0.3);
      this.scene.tweens.add({ targets: image, scaleX: width / image.width, scaleY: height / image.height, duration: WAVE.grow, ease: 'Cubic.easeOut' });
      this.scene.tweens.add({ targets: image, alpha: 0, duration: ms, ease: 'Quad.easeIn', onComplete: () => image.destroy() });
    };
    const glow = glowTexture(this.scene), wave = waveTexture(this.scene);
    // Rings along the ground, seen almost from the side.
    layer(wave, WHITE, r * 2.1, r * 0.5, 1, WAVE.fade, DEPTH.front);
    layer(wave, PALE, r * 1.4, r * 0.34, 0.6, WAVE.fade, DEPTH.front);
    // A dome of dust and light over them, behind the players.
    layer(glow, PALE, r * 3, up * 3.4, 0.8, WAVE.fade, DEPTH.behind);
    layer(glow, WHITE, r * 2.6, r * 0.5, 0.9, WAVE.flash, DEPTH.front);
    const ray = rayTexture(this.scene);
    for (let i = 0; i < BEAMS; i++) {
      const side = ((i + Math.random()) / BEAMS) * 2 - 1; // -1..1, evenly spread
      const beam = this.scene.add.image(x + side * r * 0.95, y + 2, ray).setOrigin(0.5, 1).setTint(PALE).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.front);
      const height = up * (1.15 + Math.random() * 0.35), delay = Math.abs(side) * WAVE.grow * 0.5; // the wave gets there later; the tips fade out
      beam.setAlpha(0.85).setDisplaySize(9, 1).setVisible(false);
      this.scene.tweens.add({ targets: beam, scaleY: height / beam.height, duration: WAVE.grow * 0.6, delay, ease: 'Cubic.easeOut', onStart: () => beam.setVisible(true) });
      this.scene.tweens.add({ targets: beam, alpha: 0, duration: WAVE.fade, delay, ease: 'Quad.easeIn', onComplete: () => beam.destroy() });
    }
    for (let i = 0; i < ROCKS; i++) this.rocks.emitParticleAt(x + (Math.random() * 2 - 1) * r * 0.7, y - 3);
  }
}
