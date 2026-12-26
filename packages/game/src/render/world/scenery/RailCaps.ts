import type Phaser from 'phaser';
import type { RenderView } from '../../../core/RenderView.js';
import { goldGradient } from '../../deco/materials.js';
import { toPx } from '../../draw.js';
import { texture } from '../../textures.js';
import type { Scenery, SceneryContext } from './Scenery.js';

const RES = 4, WIDTH = 12;

/** Gold end pieces on one-way platforms, inside their collision shape like the rest of the terrain. */
export class RailCaps implements Scenery {
  private readonly moving: { solid: number; x: number; y: number; image: Phaser.GameObjects.Image }[] = [];

  constructor(ctx: SceneryContext) {
    const { scene, map, materials: { palette: p } } = ctx;
    for (const s of map.solids) {
      if (!s.oneWay) continue;
      const x0 = toPx(s.shape.minX), x1 = toPx(s.shape.maxX), y = toPx(s.shape.minY), h = toPx(s.shape.maxY) - y;
      const key = `scenery-rail-cap-${h}`;
      if (!scene.textures.exists(key)) {
        texture(scene, key, WIDTH * RES, h * RES, (c) => {
          c.scale(RES, RES);
          c.fillStyle = goldGradient(c, p, 0, 0, WIDTH, h);
          c.fillRect(0, 0, WIDTH, h);
          c.fillStyle = p.goldLight;
          c.fillRect(0, 0, WIDTH, 1.2);
          c.fillStyle = p.shade;
          const cy = h / 2 + 0.5, r = Math.min(2.8, h * 0.3);
          c.beginPath();
          c.moveTo(WIDTH / 2, cy - r);
          c.lineTo(WIDTH / 2 + r, cy);
          c.lineTo(WIDTH / 2, cy + r);
          c.lineTo(WIDTH / 2 - r, cy);
          c.fill();
        });
      }
      for (const x of [x0, x1 - WIDTH]) {
        const image = scene.add.image(x, y, key).setOrigin(0).setScale(1 / RES).setDepth(2);
        if (s.path) this.moving.push({ solid: s.index, x, y, image });
      }
    }
  }

  update(view: RenderView): void {
    for (const m of this.moving) {
      const o = view.solidOffsets.get(m.solid);
      if (o) m.image.setPosition(m.x + o.x, m.y + o.y);
    }
  }
}
