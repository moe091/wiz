import Phaser from 'phaser';
import { LAMP_POST_HEIGHT, lampBulb, type LampColor, type MapLamp } from '@wiz/maps';
import type { RenderView } from '../../../core/RenderView.js';
import { goldGradient, type Ctx } from '../../deco/materials.js';
import type { DecoPalette } from '../../deco/palette.js';
import { glowTexture, texture } from '../../textures.js';
import { hex, type SceneryContext, type Switchable, type Visible } from './Scenery.js';

const RES = 4;
/** Lamp head, px: glass between stepped gold caps. The bulb is its centre. */
const HEAD = { w: 22, h: 46 };
const GLASS = { top: 13, bottom: 33, half: 7 };

const colorOf = (l: MapLamp): LampColor => l.color ?? 'accent';

/**
 * The level's lamps: gold posts on the ground, or the same head on a rod from
 * whatever is above. Part of the level (placed in the map), but not solid.
 */
export class Lamps implements Switchable {
  private readonly objects: (Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle)[] = [];
  private readonly glows: Phaser.GameObjects.Image[] = [];

  constructor({ scene, lamps, materials: { palette: p } }: SceneryContext) {
    const heads = new Map([...new Set(lamps.map(colorOf))].map((color) => [color, texture(scene, `scenery-lamp-head-${color}`, HEAD.w * RES, HEAD.h * RES, (c) => {
      c.scale(RES, RES);
      paintHead(c, p, p.lamps[color].cast);
    })] as const));
    const postH = LAMP_POST_HEIGHT - 10;
    const post = texture(scene, 'scenery-lamp-post', 30 * RES, postH * RES, (c) => {
      c.scale(RES, RES);
      paintPost(c, p, postH);
    });
    for (const lamp of lamps) {
      const b = lampBulb(lamp), color = colorOf(lamp);
      if (lamp.kind === 'post') {
        this.objects.push(scene.add.image(lamp.x, lamp.y, post).setOrigin(0.5, 1).setScale(1 / RES).setDepth(3));
      } else {
        const length = b.y - lamp.y - 10;
        this.objects.push(
          scene.add.rectangle(lamp.x, lamp.y, 2.5, length, hex(p.goldDark)).setOrigin(0.5, 0).setDepth(3),
          scene.add.rectangle(lamp.x - 0.4, lamp.y, 0.9, length, hex(p.gold)).setOrigin(0.5, 0).setDepth(3),
        );
      }
      // The head shines by itself, so it sits above the level's darkness.
      this.objects.push(scene.add.image(b.x, b.y, heads.get(color)!).setScale(1 / RES).setDepth(7));
      const glow = scene.add.image(b.x, b.y, glowTexture(scene)).setTint(hex(p.lamps[color].glow)).setBlendMode(Phaser.BlendModes.ADD).setDisplaySize(46, 62).setDepth(7);
      this.glows.push(glow);
      this.objects.push(glow);
    }
  }

  setVisible(on: boolean): void {
    for (const o of this.objects) o.setVisible(on);
  }

  update(_view: RenderView, _visible: Visible, timeMs: number): void {
    this.glows.forEach((g, i) => g.setAlpha(0.5 + 0.06 * Math.sin(timeMs / 700 + i * 2)));
  }
}

/** Stepped caps like a deco skyscraper, above and below a tall glass with gold bars. */
function paintHead(c: Ctx, p: DecoPalette, light: string): void {
  const cx = HEAD.w / 2, { top, bottom, half } = GLASS;
  const glass = c.createLinearGradient(0, top, 0, bottom);
  glass.addColorStop(0, light);
  glass.addColorStop(0.5, '#f6ecff');
  glass.addColorStop(1, light);
  c.fillStyle = glass;
  c.fillRect(cx - half, top, half * 2, bottom - top);
  c.fillStyle = goldGradient(c, p, 0, 0, HEAD.w, HEAD.h);
  const block = (y: number, w: number, h: number): void => c.fillRect(cx - w / 2, y, w, h);
  block(0, 2.5, 4);
  block(4, 7, 3);
  block(7, 13, 3);
  block(10, 19, 3);
  block(bottom, 19, 3);
  block(bottom + 3, 12, 3);
  block(bottom + 6, 5, 4);
  for (const dx of [-half - 0.2, -half / 3 - 0.4, half / 3 - 0.4, half - 1]) c.fillRect(cx + dx, top, 1.1, bottom - top);
}

function paintPost(c: Ctx, p: DecoPalette, h: number): void {
  const cx = 15;
  c.fillStyle = goldGradient(c, p, cx - 3, 0, 6, h * 0.4);
  c.fillRect(cx - 1.8, 0, 3.6, h);
  c.fillStyle = goldGradient(c, p, 0, h - 14, 30, 14);
  for (const [y, w, bh] of [[14, 8, 5], [9, 15, 4], [5, 23, 5]] as const) c.fillRect(cx - w / 2, h - y, w, bh);
}
