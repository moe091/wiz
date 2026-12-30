import Phaser from 'phaser';
import type { SimEvent } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import type { Fire } from '../Fire.js';
import { SpikeRenderer } from './SpikeRenderer.js';
import { castLook, spellLook, type CastLook } from '../spellLooks.js';
import { glowTexture } from '../textures.js';

/** A projectile that moved further than this (px) in one frame was corrected or replaced: no trail across the gap. */
const MAX_STEP = 250;

interface Ball {
  readonly spell: number;
  readonly cast: CastLook;
  readonly halo: Phaser.GameObjects.Image;
  x: number;
  y: number;
  /** Distance flown so far, in px. */
  flown: number;
  seen: boolean;
}

/** Spell projectiles: a white-hot ball in a glow of the spell's colours, trailing fire. Spikes have their own renderer. */
export class ProjectileRenderer {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly balls = new Map<string, Ball>();
  private readonly spikes: SpikeRenderer;

  constructor(private readonly scene: Phaser.Scene, private readonly fire: Fire) {
    this.g = scene.add.graphics().setDepth(12);
    this.spikes = new SpikeRenderer(scene, fire);
  }

  update(view: RenderView, timeMs: number, events: readonly SimEvent[]): void {
    this.spikes.update(view, timeMs, events);
    const g = this.g.clear();
    for (const b of this.balls.values()) b.seen = false;
    for (const q of view.projectiles) {
      const charged = q.state.charged === 1, { shape, core, glow, radius } = spellLook(q.state.spell, charged);
      if (shape !== 'ball') continue;
      const cast = castLook(q.def, view.spells[q.state.spell], charged), r = radius * cast.scale;
      const flicker = 1 + 0.08 * Math.sin(timeMs / 40 + q.state.spawnTick) + 0.05 * Math.sin(timeMs / 17);
      const ball = this.track(q.key, q.state.spell, cast, q.x, q.y);
      ball.halo.setPosition(q.x, q.y).setDisplaySize(r * 7 * flicker, r * 7 * flicker).setAlpha(cast.glow);

      // Hottest at the front.
      const speed = Math.hypot(q.state.vx, q.state.vy) || 1, fx = q.state.vx / speed, fy = q.state.vy / speed;
      g.fillStyle(glow, 1).fillCircle(q.x, q.y, r);
      g.fillStyle(core, 1).fillCircle(q.x + fx * r * 0.12, q.y + fy * r * 0.12, r * 0.78);
      g.fillStyle(charged ? 0xffffff : 0xfffbe8, 1).fillCircle(q.x + fx * r * 0.25, q.y + fy * r * 0.25, r * 0.5 * flicker);
    }
    for (const [key, b] of this.balls) {
      if (b.seen) continue;
      this.fire.burst(b.spell, b.x, b.y, 45, 5, 14, b.cast); // also when it just runs out, without an explosion
      b.halo.destroy();
      this.balls.delete(key);
    }
  }

  private track(key: string, spell: number, cast: CastLook, x: number, y: number): Ball {
    let b = this.balls.get(key);
    if (!b) {
      const halo = this.scene.add.image(x, y, glowTexture(this.scene)).setTint(spellLook(spell, cast.charged).glow)
        .setBlendMode(Phaser.BlendModes.ADD).setDepth(12);
      this.balls.set(key, (b = { spell, cast, halo, x, y, flown: 0, seen: true }));
    }
    const step = Math.hypot(x - b.x, y - b.y);
    if (step > 0 && step < MAX_STEP) this.fire.trail(spell, b.x, b.y, x, y, b.flown, cast);
    b.flown += step;
    b.x = x;
    b.y = y;
    b.seen = true;
    return b;
  }
}
