import Phaser from 'phaser';
import { AIM_STEPS, type CompiledMap } from '@wiz/sim';
import type { RenderView } from '../core/RenderView.js';
import { PLAYER_COLORS, polygonPoints, toPx } from './draw.js';

const COLORS = {
  solid: 0x3b4252, solidEdge: 0x5e6a82, oneWay: 0x2a9d8f, kinematic: 0xd08770, kinematicOneWay: 0xebcb8b,
  mana: 0x81a1c1, dash: 0xffffff, levitate: 0xa3be8c, hp: 0xa3be8c, hpLow: 0xbf616a,
  fireCore: 0xffd166, fireGlow: 0xef6c35,
};

/**
 * Draws the world from a RenderView: terrain once, then moving solids and
 * players every frame. Holds Phaser objects only, no game state; whatever
 * session produced the view, this draws it the same way.
 */
export class WorldRenderer {
  private readonly kinematic = new Map<number, Phaser.GameObjects.Graphics>();
  private readonly players: Phaser.GameObjects.Graphics;
  private readonly projectiles: Phaser.GameObjects.Graphics;
  private time = 0;

  constructor(scene: Phaser.Scene, map: CompiledMap) {
    const statics = scene.add.graphics();
    for (const s of map.solids) {
      const g = s.path ? scene.add.graphics() : statics;
      const fill = s.path ? (s.oneWay ? COLORS.kinematicOneWay : COLORS.kinematic) : s.oneWay ? COLORS.oneWay : COLORS.solid;
      const pts = polygonPoints(s.shape.verts);
      g.fillStyle(fill, 1);
      g.fillPoints(pts, true, true);
      if (!s.oneWay) {
        g.lineStyle(1, s.path ? 0xffffff : COLORS.solidEdge, s.path ? 0.4 : 1);
        g.strokePoints(pts, true, true);
      }
      if (s.path) this.kinematic.set(s.index, g);
    }
    this.players = scene.add.graphics().setDepth(10);
    this.projectiles = scene.add.graphics().setDepth(12);
  }

  update(view: RenderView, frameMs = 16): void {
    this.time += frameMs;
    for (const [i, g] of this.kinematic) {
      const o = view.solidOffsets.get(i);
      if (o) g.setPosition(o.x, o.y);
    }

    const cfg = view.playerConfig;
    const w = toPx(cfg.width), h = toPx(cfg.height);
    const g = this.players;
    g.clear();
    for (const [id, pose] of view.players) {
      const p = pose.state;
      if (p.respawnTicks > 0) continue; // dead
      const { x, y } = pose;
      // Blink while spawn-protected.
      const alpha = p.spawnProtect > 0 && Math.floor(this.time / 80) % 2 === 0 ? 0.35 : 1;
      g.fillStyle(PLAYER_COLORS[id % PLAYER_COLORS.length]!, alpha);
      g.fillRect(x, y, w, h);
      if (p.dashTicks > 0 || p.levitating) {
        g.lineStyle(2, p.dashTicks > 0 ? COLORS.dash : COLORS.levitate, 0.9);
        g.strokeRect(x - 1, y - 1, w + 2, h + 2);
      }
      // Eye on the facing side.
      g.fillStyle(0xffffff, 0.9);
      g.fillRect(p.facing > 0 ? x + w - 6 : x + 2, y + 7, 4, 4);

      // Aim tick.
      const a = (p.aim / AIM_STEPS) * Math.PI * 2;
      const cx = x + w / 2, cy = y + h / 2;
      g.lineStyle(2, 0xffffff, 0.5);
      g.lineBetween(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14, cx + Math.cos(a) * 22, cy + Math.sin(a) * 22);

      // Health over mana.
      const hpFrac = Math.max(0, p.hp) / cfg.maxHp;
      g.fillStyle(0x000000, 0.5);
      g.fillRect(x - 6, y - 15, w + 12, 9);
      g.fillStyle(hpFrac > 0.35 ? COLORS.hp : COLORS.hpLow, 1);
      g.fillRect(x - 6, y - 15, (w + 12) * hpFrac, 4);
      g.fillStyle(COLORS.mana, 1);
      g.fillRect(x - 6, y - 10, (w + 12) * (p.mana / cfg.maxMana), 3);
    }

    const pg = this.projectiles;
    pg.clear();
    for (const q of view.projectiles) {
      const r = q.size / 2;
      const flicker = 1 + 0.12 * Math.sin(this.time / 40 + q.state.spawnTick);
      pg.fillStyle(COLORS.fireGlow, 0.35);
      pg.fillCircle(q.x, q.y, r * 1.6 * flicker);
      pg.fillStyle(COLORS.fireGlow, 0.9);
      pg.fillCircle(q.x, q.y, r);
      pg.fillStyle(COLORS.fireCore, 1);
      pg.fillCircle(q.x - q.state.vx / 512, q.y - q.state.vy / 512, r * 0.55);
    }
  }
}
