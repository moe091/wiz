import Phaser from 'phaser';
import type { SimEvent } from '@wiz/sim';
import type { RenderView } from '../core/RenderView.js';
import { toPx } from './draw.js';
import type { Fire } from './Fire.js';
import { castLook, spellLook } from './spellLooks.js';
import { blastTexture, glowTexture } from './textures.js';

/** Players are drawn at 10. */
const DEPTH = { blaze: 8, flash: 13 };
/** An explosion reaches full size, then burns out. */
const BLAST_MS = { flash: 110, grow: 170, wave: 310, linger: 620 };
/** Drawn size relative to the splash radius. The outermost part, left out, does next to no damage. */
const BLAST_SCALE = 0.82;
const IMMUNE_MS = 250;

/**
 * Short-lived visuals driven by sim events: explosions, deaths, and numbers
 * for the damage local players deal and take (not everyone else's). Events arrive de-duplicated from the session, so a rollback never
 * plays an effect twice.
 */
export class EffectsRenderer {
  /** When each player's last 'Immune' appeared (ms). */
  private readonly immuneAt = new Map<number, number>();

  constructor(private readonly scene: Phaser.Scene, private readonly fire: Fire) {}

  update(view: RenderView, events: readonly SimEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'explode':
          if (spellLook(e.other).shape !== 'ball') break; // spikes shatter: SpikeRenderer
          this.explosion(view, e);
          break;
        case 'hit':
          this.damageNumber(view, e);
          break;
        case 'blocked':
          this.immune(view, e);
          break;
        case 'death': {
          const pose = view.players.get(e.player);
          if (pose) {
            const w = toPx(view.playerConfig.width);
            this.burst(pose.x + w / 2, pose.y + toPx(view.playerConfig.height) / 2);
            this.floatText(pose.x + w / 2, pose.y - 20, e.other >= 0 ? `KO by ${view.names.get(e.other) ?? `p${e.other}`}` : 'KO', { color: '#ffffff', size: 13 });
          }
          break;
        }
        default:
          break;
      }
    }
  }

  /** Dealt: gold, rising from the target. Taken: red with a minus, dropping from you. Bigger hits, bigger numbers. */
  private damageNumber(view: RenderView, e: SimEvent): void {
    const taken = view.localPlayerIds.includes(e.player);
    if (!taken && !view.localPlayerIds.includes(e.other)) return;
    const size = 28 + Math.min(16, e.value * 0.4);
    const x = toPx(e.x) + Phaser.Math.Between(-12, 12), y = toPx(e.y); // apart, for several hits in a row
    if (taken) this.floatText(x, y + 24 + size, `-${e.value}`, { color: '#ff3d3d', size, stroke: '#2b0000', rise: -(24 + size / 2) });
    else this.floatText(x, y - 24, `${e.value}`, { color: '#ffd84a', size });
  }

  /** In place of a number. Once for a volley of hits, or the words would cover each other. */
  private immune(view: RenderView, e: SimEvent): void {
    const { localPlayerIds: mine } = view, now = this.scene.time.now;
    if (!mine.includes(e.player) && !mine.includes(e.other)) return;
    if (now - (this.immuneAt.get(e.player) ?? -Infinity) < IMMUNE_MS) return;
    this.immuneAt.set(e.player, now);
    this.floatText(toPx(e.x), toPx(e.y) - 40, 'Immune', { color: '#ffffff', size: 26 });
  }

  /** Fills most of the area the splash reaches, quickly, then burns out slowly enough to be read. */
  private explosion(view: RenderView, e: SimEvent): void {
    const spell = e.other, def = view.spellOf(view.players.get(e.player)?.state, spell), cast = castLook(def, view.spells[spell]);
    const { core, glow, fire } = spellLook(spell), x = toPx(e.x), y = toPx(e.y), r = Math.max(12, toPx(def?.splashRadius ?? 0) * BLAST_SCALE);
    /** One additive layer: grows from `from` to `to` px across, then fades. */
    const layer = (key: string, color: number, from: number, to: number, alpha: number, fadeMs: number, depth = DEPTH.blaze): void => {
      const image = this.scene.add.image(x, y, key).setTint(color).setBlendMode(Phaser.BlendModes.ADD)
        .setDisplaySize(from, from).setAlpha(alpha * cast.glow).setDepth(depth).setAngle(Math.random() * 360);
      const scale = to / image.width;
      this.scene.tweens.add({ targets: image, scaleX: scale, scaleY: scale, duration: BLAST_MS.grow, ease: 'Cubic.easeOut' });
      this.scene.tweens.add({ targets: image, angle: `+=${Phaser.Math.Between(-40, 40)}`, duration: fadeMs });
      this.scene.tweens.add({ targets: image, alpha: 0, duration: fadeMs, ease: 'Sine.easeIn', onComplete: () => image.destroy() });
    };
    const flames = blastTexture(this.scene), soft = glowTexture(this.scene);
    // Behind the players: a blast must never hide who is standing in it.
    layer(flames, fire[3] ?? glow, r * 0.6, r * 2, 1, BLAST_MS.linger);
    layer(flames, glow, r * 0.5, r * 1.75, 0.7, BLAST_MS.linger * 0.75);
    layer(flames, core, r * 0.4, r * 1.1, 0.6, BLAST_MS.linger * 0.5);
    layer(soft, glow, r, r * 3, 0.8, BLAST_MS.linger * 0.8); // light on the surroundings
    layer(soft, 0xffffff, r * 0.6, r * 1.2, 0.9, BLAST_MS.flash, DEPTH.flash);

    // A shock wave marks the blast's edge as it opens up.
    const wave = this.scene.add.circle(x, y, r * 0.3).setStrokeStyle(2.5, core, 0.7).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.blaze);
    this.scene.tweens.add({ targets: wave, radius: r, duration: BLAST_MS.grow, ease: 'Cubic.easeOut' });
    this.scene.tweens.add({ targets: wave, alpha: 0, duration: BLAST_MS.wave, ease: 'Quad.easeOut', onComplete: () => wave.destroy() });

    this.fire.burst(spell, x, y, r, Math.round(30 * cast.glow), Math.round(100 * cast.glow), cast);
  }

  private burst(x: number, y: number): void {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const dot = this.scene.add.rectangle(x, y, 4, 4, 0xffffff, 0.9).setDepth(14);
      this.scene.tweens.add({
        targets: dot, x: x + Math.cos(a) * 40, y: y + Math.sin(a) * 40, alpha: 0, duration: 500, onComplete: () => dot.destroy(),
      });
    }
  }

  private floatText(x: number, y: number, text: string, style: { color: string; size: number; stroke?: string; rise?: number }): void {
    const { color, size, stroke = '#000', rise = 28 + size / 2 } = style;
    const t = this.scene.add
      .text(x, y, text, { fontFamily: 'monospace', fontSize: `${size}px`, fontStyle: 'bold', color, stroke, strokeThickness: size / 5 })
      .setOrigin(0.5, 1)
      .setDepth(20)
      .setResolution(2) // the camera zooms in on it
      .setScale(1.7);
    this.scene.tweens.add({ targets: t, scale: 1, duration: 140, ease: 'Quad.easeOut' });
    this.scene.tweens.add({ targets: t, y: y - rise, alpha: 0, duration: 900, ease: 'Quad.easeIn', onComplete: () => t.destroy() });
  }
}
