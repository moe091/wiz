import Phaser from 'phaser';
import { AIM_STEPS, NO_SIDE } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { css, toPx } from '../draw.js';
import { isDead, playerColor } from './PlayerBodies.js';

const COLORS = { hp: 0xa3be8c, hpLow: 0xbf616a, mana: 0x81a1c1 };
const NAME_COLOR = '#f4efe0';

/** Name, health and mana above each player, plus a small aim tick. Independent of how bodies are drawn. */
export class Nameplates {
  private readonly g: Phaser.GameObjects.Graphics;

  private readonly names = new Map<number, Phaser.GameObjects.Text>();

  constructor(private readonly scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(15);
  }

  /** `bodyHeight`: how far above the feet the body reaches (px). */
  update(view: RenderView, bodyHeight: number): void {
    const cfg = view.playerConfig;
    const w = toPx(cfg.width), h = toPx(cfg.height);
    const top = Math.max(h, bodyHeight);
    const g = this.g.clear();
    for (const [id, text] of this.names) {
      text.setVisible(false); // until its player turns out to be in view and alive
      if (view.names.has(id)) continue;
      text.destroy();
      this.names.delete(id);
    }
    for (const [id, { x, y, state: p }] of view.players) {
      if (isDead(p)) continue;
      const cx = x + w / 2, feet = y + h;

      // Aim tick around the body's centre.
      const a = (p.aim / AIM_STEPS) * Math.PI * 2, cy = y + h / 2;
      g.lineStyle(2, 0xffffff, 0.5);
      g.lineBetween(cx + Math.cos(a) * 16, cy + Math.sin(a) * 16, cx + Math.cos(a) * 24, cy + Math.sin(a) * 24);

      // Health over mana.
      const { maxHp, maxMana } = view.statsOf(p);
      const bw = Math.max(w + 12, 32), bx = cx - bw / 2, by = feet - top - 13;
      const hpFrac = Math.max(0, p.hp) / maxHp;
      g.fillStyle(0x000000, 0.5);
      g.fillRect(bx, by, bw, 9);
      g.fillStyle(hpFrac > 0.35 ? COLORS.hp : COLORS.hpLow, 1);
      g.fillRect(bx, by, bw * hpFrac, 4);
      g.fillStyle(COLORS.mana, 1);
      g.fillRect(bx, by + 5, bw * (p.mana / maxMana), 3);

      const name = view.names.get(id);
      if (name) this.nameText(id, name).setColor(p.side === NO_SIDE ? NAME_COLOR : css(playerColor(p))).setPosition(cx, by - 2).setVisible(true);
    }
  }

  private nameText(id: number, name: string): Phaser.GameObjects.Text {
    let text = this.names.get(id);
    if (!text) {
      const style = { fontFamily: 'system-ui, sans-serif', fontSize: '11px', fontStyle: 'bold', color: NAME_COLOR, stroke: '#04100c', strokeThickness: 3 };
      // Drawn at a higher resolution, because the camera zooms in on it.
      text = this.scene.add.text(0, 0, name, style).setOrigin(0.5, 1).setDepth(15).setResolution(3);
      this.names.set(id, text);
    }
    if (text.text !== name) text.setText(name);
    return text;
  }
}
