import Phaser from 'phaser';
import type { SimEvent } from '@wiz/sim';
import type { ProjectilePose, RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import type { Fire } from '../Fire.js';
import { spellLook } from '../spellLooks.js';
import { glowTexture, spikeTexture } from '../textures.js';

const DEPTH = 12;
/** px, tip to crown. */
const LENGTH = 55;
/** Embers per px fallen. */
const SPARKS = 1 / 24;
const SHARDS = 5;
/** How long to remember broken spikes, so a correction can't break one twice. */
const MEMORY_MS = 3000;

interface Spike {
  /** Caster and spawn tick, as in 'explode' events. */
  readonly id: string;
  readonly spell: number;
  readonly body: Phaser.GameObjects.Image;
  readonly halo: Phaser.GameObjects.Image;
  /** The light it falls out of. */
  readonly gate: Phaser.GameObjects.Image;
  x: number;
  /** Tip. */
  y: number;
  seen: boolean;
}

/**
 * Falling ice spikes. Each comes out of thin air at the point where it was
 * drawn: only what has passed that point is visible, tip first. Shatters when
 * it is gone, or on the spot if it hits someone before it was ever visible.
 */
export class SpikeRenderer {
  private readonly live = new Map<string, Spike>();
  /** Broken spikes by caster and spawn tick, and when they broke. */
  private readonly broken = new Map<string, number>();

  constructor(private readonly scene: Phaser.Scene, private readonly fire: Fire) {}

  update(view: RenderView, timeMs: number, events: readonly SimEvent[]): void {
    for (const s of this.live.values()) s.seen = false;
    for (const q of view.projectiles) {
      if (spellLook(q.state.spell).shape === 'spike') this.draw(q);
    }
    for (const e of events) {
      if (e.type === 'explode' && spellLook(e.other).shape === 'spike') this.shatter(`${e.player}:${e.value}`, e.other, toPx(e.x), toPx(e.y), timeMs);
    }
    for (const [key, s] of this.live) {
      if (s.seen) continue;
      this.shatter(s.id, s.spell, s.x, s.y, timeMs);
      for (const o of [s.body, s.halo, s.gate]) o.destroy();
      this.live.delete(key);
    }
    for (const [key, t] of this.broken) if (timeMs - t > MEMORY_MS) this.broken.delete(key);
  }

  private draw(q: ProjectilePose): void {
    const gateY = q.top;
    const fallen = Math.max(0, q.y - gateY);
    const tip = q.y + Math.min(fallen, q.size / 2); // the hitbox is at the tip; it starts right on the point drawn
    const out = Math.min(1, (tip - gateY) / LENGTH);

    let s = this.live.get(q.key);
    if (!s) this.live.set(q.key, (s = this.add(`${q.state.owner}:${q.state.spawnTick}`, q.state.spell, q.x, tip)));
    const { body, halo, gate } = s, h = body.frame.height;
    body.setPosition(q.x, tip).setCrop(0, h * (1 - out), body.frame.width, h * out);
    halo.setPosition(q.x, tip - LENGTH * 0.4 * out).setAlpha(0.55 * out);
    gate.setPosition(q.x, gateY).setAlpha(1 - out * out).setVisible(out < 1);
    if (Math.random() < Math.abs(tip - s.y) * SPARKS) this.fire.sparks(s.spell, q.x, tip - LENGTH * out * 0.7, 1, 7);
    s.x = q.x;
    s.y = tip;
    s.seen = true;
  }

  private add(id: string, spell: number, x: number, y: number): Spike {
    const { glow, core, radius } = spellLook(spell), { scene } = this;
    const light = (w: number, h: number, tint: number): Phaser.GameObjects.Image =>
      scene.add.image(x, y, glowTexture(scene)).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH).setDisplaySize(w, h);
    const halo = light(radius * 6, LENGTH * 2, glow), gate = light(radius * 6, 14, core);
    const body = scene.add.image(x, y, spikeTexture(scene)).setOrigin(0.5, 1).setDepth(DEPTH).setDisplaySize(radius * 2, LENGTH);
    return { id, spell, body, halo, gate, x, y, seen: true };
  }

  private shatter(id: string, spell: number, x: number, y: number, timeMs: number): void {
    if (this.broken.has(id)) return;
    this.broken.set(id, timeMs);
    const { glow } = spellLook(spell), { scene } = this;
    this.fire.burst(spell, x, y - 6, 42, 4, 12);
    const flash = scene.add.image(x, y - 6, glowTexture(scene)).setTint(glow).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH).setDisplaySize(90, 90);
    scene.tweens.add({ targets: flash, alpha: 0, duration: 180, onComplete: () => flash.destroy() });
    for (let i = 0; i < SHARDS; i++) {
      const side = (i / (SHARDS - 1)) * 2 - 1, size = Phaser.Math.FloatBetween(0.25, 0.45);
      const shard = scene.add.image(x + side * 5, y - 12, spikeTexture(scene)).setDepth(DEPTH).setAngle(Math.random() * 360)
        .setDisplaySize(20 * size, LENGTH * size);
      const ms = Phaser.Math.Between(260, 420), up = Phaser.Math.Between(16, 36);
      scene.tweens.add({ targets: shard, x: x + side * 40, angle: `+=${side * 300}`, alpha: { value: 0, ease: 'Cubic.easeIn' }, duration: ms, onComplete: () => shard.destroy() });
      scene.tweens.add({ targets: shard, y: `-=${up}`, duration: ms / 2, ease: 'Quad.easeOut', yoyo: true });
    }
  }
}
