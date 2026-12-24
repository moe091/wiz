import Phaser from 'phaser';
import { AIM_STEPS } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import { isDead } from './PlayerBodies.js';

const COLORS = { hp: 0xa3be8c, hpLow: 0xbf616a, mana: 0x81a1c1 };

/** Health and mana bars above each player, plus a small aim tick. Independent of how bodies are drawn. */
export class Nameplates {
  private readonly g: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(15);
  }

  /** `bodyHeight`: how far above the feet the body reaches (px). */
  update(view: RenderView, bodyHeight: number): void {
    const cfg = view.playerConfig;
    const w = toPx(cfg.width), h = toPx(cfg.height);
    const top = Math.max(h, bodyHeight);
    const g = this.g.clear();
    for (const { x, y, state: p } of view.players.values()) {
      if (isDead(p)) continue;
      const cx = x + w / 2, feet = y + h;

      // Aim tick around the body's centre.
      const a = (p.aim / AIM_STEPS) * Math.PI * 2, cy = y + h / 2;
      g.lineStyle(2, 0xffffff, 0.5);
      g.lineBetween(cx + Math.cos(a) * 16, cy + Math.sin(a) * 16, cx + Math.cos(a) * 24, cy + Math.sin(a) * 24);

      // Health over mana.
      const bw = Math.max(w + 12, 32), bx = cx - bw / 2, by = feet - top - 13;
      const hpFrac = Math.max(0, p.hp) / cfg.maxHp;
      g.fillStyle(0x000000, 0.5);
      g.fillRect(bx, by, bw, 9);
      g.fillStyle(hpFrac > 0.35 ? COLORS.hp : COLORS.hpLow, 1);
      g.fillRect(bx, by, bw * hpFrac, 4);
      g.fillStyle(COLORS.mana, 1);
      g.fillRect(bx, by + 5, bw * (p.mana / cfg.maxMana), 3);
    }
  }
}
