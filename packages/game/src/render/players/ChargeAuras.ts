import Phaser from 'phaser';
import { StatusId } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import { CHARGE } from '../spellLooks.js';
import { glowTexture, sparkTexture } from '../textures.js';
import { statusStrength } from './PlayerBodies.js';

/** Players are drawn at 10. */
const BEHIND = 9, FRONT = 11;
/** px */
const HALO = 175, SHEEN = 74;
/** Sparks drawn in towards the player: a second and player, from how far (px), and for how long (ms). */
const SPARKS = { rate: 26, from: 52, ms: 380, size: 11 };
/** It flares up when it begins (ms). */
const FLARE = 260;

interface Aura {
  readonly halo: Phaser.GameObjects.Image;
  readonly sheen: Phaser.GameObjects.Image;
  age: number;
}

/**
 * Players who have parried and not used it yet glow purple, themselves and
 * around them, and gather sparks: their next fireball is a strong one. From
 * state, so the same for everybody.
 */
export class ChargeAuras {
  private readonly auras = new Map<number, Aura>();
  private readonly sparks: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(private readonly scene: Phaser.Scene) {
    const key = sparkTexture(scene), px = scene.textures.getFrame(key).width;
    this.sparks = scene.add.particles(0, 0, key, {
      emitting: false, maxAliveParticles: 300, blendMode: Phaser.BlendModes.ADD, color: [CHARGE.glow, CHARGE.core],
      lifespan: SPARKS.ms, scale: { start: 0, end: SPARKS.size / px }, alpha: { start: 1, end: 0.4 },
    }).setDepth(FRONT);
  }

  update(view: RenderView, frameMs: number, timeMs: number): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const [id, pose] of view.players) {
      let aura = this.auras.get(id);
      if (statusStrength(pose, StatusId.Charged) === 0) {
        if (aura) this.remove(id, aura);
        continue;
      }
      if (!aura) {
        const image = (depth: number): Phaser.GameObjects.Image => this.scene.add.image(0, 0, glowTexture(this.scene)).setTint(CHARGE.glow).setBlendMode(Phaser.BlendModes.ADD).setDepth(depth);
        this.auras.set(id, (aura = { halo: image(BEHIND), sheen: image(FRONT), age: 0 }));
      }
      const x = pose.x + w / 2, y = pose.y + h / 2, flare = Math.max(0, 1 - aura.age / FLARE), size = 1 + 0.07 * Math.sin(timeMs / 130) + 0.6 * flare;
      aura.age += frameMs;
      aura.halo.setPosition(x, y).setDisplaySize(HALO * size, HALO * size).setAlpha(0.95);
      aura.sheen.setPosition(x, y).setDisplaySize(SHEEN * size, SHEEN * size * 1.25).setAlpha(0.5 + 0.4 * flare);
      const n = (SPARKS.rate * frameMs) / 1000;
      for (let i = Math.floor(n + Math.random()); i > 0; i--) this.gather(x, y);
    }
    for (const [id, aura] of this.auras) if (!view.players.has(id)) this.remove(id, aura);
  }

  /** One spark that flies from somewhere around to the middle. */
  private gather(x: number, y: number): void {
    const a = Math.random() * Math.PI * 2, dx = Math.cos(a) * SPARKS.from, dy = Math.sin(a) * SPARKS.from, p = this.sparks.emitParticleAt(x + dx, y + dy, 1);
    if (!p) return;
    p.velocityX = (-dx * 800) / SPARKS.ms;
    p.velocityY = (-dy * 800) / SPARKS.ms;
  }

  private remove(id: number, aura: Aura): void {
    aura.halo.destroy();
    aura.sheen.destroy();
    this.auras.delete(id);
  }
}
