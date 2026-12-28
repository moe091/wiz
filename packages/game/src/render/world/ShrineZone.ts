import Phaser from 'phaser';
import type { SimEvent } from '@wiz/sim';
import { SHRINE_COLOR, sideLook } from '../../core/modes.js';
import { areaPx, type RenderView } from '../../core/RenderView.js';
import { shrineCloseTo } from '../../core/shrine.js';
import { vivid } from '../draw.js';

/** Over the level and its darkness, below players and spells. */
const DEPTH = 6;
const CORNER = 90;
/** Claiming lights the whole area up for this long. */
const FLASH_MS = 900;

/**
 * The shrine that counts now: its area lit in purple with a frame and bold
 * corners, faintly before it opens. It turns a side's colour and beats faster
 * once that side is close to claiming it. How close exactly is up to the bar
 * in the UI. All from state, but the flash.
 */
export class ShrineZone {
  private readonly frame: Phaser.GameObjects.Graphics;
  private readonly glow: Phaser.GameObjects.Graphics;
  private readonly flash: Phaser.GameObjects.Rectangle;
  private flashLeft = 0;
  /** Where the glow is in its beat (radians). */
  private phase = 0;

  constructor(scene: Phaser.Scene) {
    // Mixed in, not added as light: next to orange lamps, added purple is pink and added red orange.
    this.glow = scene.add.graphics().setDepth(DEPTH);
    this.frame = scene.add.graphics().setDepth(DEPTH);
    this.flash = scene.add.rectangle(0, 0, 1, 1).setOrigin(0).setDepth(DEPTH).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
  }

  update(view: RenderView, frameMs: number, events: readonly SimEvent[]): void {
    for (const e of events) {
      const area = e.type === 'shrineClaim' ? view.map.shrines[e.value] : undefined;
      if (!area) continue;
      const { x, y, w, h } = areaPx(area);
      this.flash.setPosition(x, y).setSize(w, h).setFillStyle(sideLook(e.other).color, 1);
      this.flashLeft = FLASH_MS;
    }
    this.flashLeft = Math.max(0, this.flashLeft - frameMs);
    this.flash.setVisible(this.flashLeft > 0).setAlpha(0.45 * (this.flashLeft / FLASH_MS) ** 2);

    this.frame.clear();
    this.glow.clear();
    if (!view.shrine) return;
    const { state, progress, area: { x, y, w, h } } = view.shrine, open = state.opensIn === 0;
    const close = shrineCloseTo(state.side, progress), color = close >= 0 ? sideLook(close).color : SHRINE_COLOR;
    this.phase = (this.phase + frameMs / (close >= 0 ? 160 : 420)) % (Math.PI * 2);
    const beat = 0.5 + 0.5 * Math.sin(this.phase);

    this.frame.lineStyle(2, color, open ? 0.7 : 0.25 + 0.1 * beat).strokeRect(x, y, w, h);
    this.glow.fillStyle(vivid(color), !open ? 0.07 : close >= 0 ? 0.24 + 0.1 * beat : 0.24 + 0.03 * beat).fillRect(x, y, w, h);
    if (open) this.corners(x, y, w, h, color, 0.75 + 0.25 * beat);
  }

  private corners(x: number, y: number, w: number, h: number, color: number, alpha: number): void {
    const g = this.frame.lineStyle(7, color, alpha);
    for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as const) {
      g.beginPath();
      g.moveTo(cx + dx * CORNER, cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + dy * CORNER);
      g.strokePath();
    }
  }
}
