import Phaser from 'phaser';
import type { SimEvent } from '@wiz/sim';
import type { RenderView } from '../core/RenderView.js';
import { toPx } from './draw.js';
import { spellLook, type SpellLook } from './spellLooks.js';

/**
 * Short-lived visuals driven by sim events: explosions, damage numbers,
 * deaths. Events arrive de-duplicated from the session, so a rollback never
 * plays an effect twice.
 */
export class EffectsRenderer {
  constructor(private readonly scene: Phaser.Scene) {}

  update(view: RenderView, events: readonly SimEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'explode':
          this.explosion(toPx(e.x), toPx(e.y), toPx(view.spells[e.other]?.splashRadius ?? 0), spellLook(e.other));
          break;
        case 'hit':
          this.floatText(toPx(e.x), toPx(e.y) - 24, `-${e.value}`, '#ff8a65', 14);
          break;
        case 'death': {
          const pose = view.players.get(e.player);
          if (pose) {
            const w = toPx(view.playerConfig.width);
            this.burst(pose.x + w / 2, pose.y + toPx(view.playerConfig.height) / 2);
            this.floatText(pose.x + w / 2, pose.y - 20, e.other >= 0 ? `KO by p${e.other}` : 'KO', '#ffffff', 13);
          }
          break;
        }
        default:
          break;
      }
    }
  }

  private explosion(x: number, y: number, radius: number, { core: coreColor, glow }: SpellLook): void {
    const ring = this.scene.add.circle(x, y, Math.max(6, radius * 0.25), glow, 0.55).setDepth(13);
    this.scene.tweens.add({
      targets: ring, radius: Math.max(10, radius), alpha: 0, duration: 260, ease: 'Quad.easeOut', onComplete: () => ring.destroy(),
    });
    const core = this.scene.add.circle(x, y, 9, coreColor, 1).setDepth(14);
    this.scene.tweens.add({ targets: core, scale: 2.2, alpha: 0, duration: 180, onComplete: () => core.destroy() });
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

  private floatText(x: number, y: number, text: string, color: string, size: number): void {
    const t = this.scene.add
      .text(x, y, text, { fontFamily: 'monospace', fontSize: `${size}px`, color, stroke: '#000', strokeThickness: 3 })
      .setOrigin(0.5, 1)
      .setDepth(20);
    this.scene.tweens.add({ targets: t, y: y - 28, alpha: 0, duration: 800, onComplete: () => t.destroy() });
  }
}
