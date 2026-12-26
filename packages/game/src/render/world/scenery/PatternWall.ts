import type Phaser from 'phaser';
import type { DecoPalette } from '../../deco/palette.js';
import { goldRing, leatherTile } from '../../deco/materials.js';
import { RELIEF_SIZE, reliefTile } from '../../deco/relief.js';
import { mapBounds } from '../../draw.js';
import { texture } from '../../textures.js';
import type { SceneryContext, Switchable } from './Scenery.js';

const MARGIN = 6000;
const FAR = { plain: 'scenery-wall-far', purple: 'scenery-wall-far-purple' };

/**
 * Alternative background to Hall: deco relief, darkened and out of focus,
 * plus a nearer layer of large faint rings, both scrolling slower than the level.
 * Optionally with its marble and spheres in purple.
 */
export class PatternWall implements Switchable {
  private readonly far: Phaser.GameObjects.TileSprite;
  private readonly near: Phaser.GameObjects.TileSprite;

  constructor({ scene, map, materials: { palette: p } }: SceneryContext) {
    const S = RELIEF_SIZE, leather = leatherTile(p), b = mapBounds(map);
    const paintFar = (key: string, marble: DecoPalette): string => texture(scene, key, S, S, (c) => {
      const relief = reliefTile(p, leather, marble);
      c.filter = 'blur(3px)';
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) c.drawImage(relief, dx, dy);
      c.filter = 'none';
      c.globalAlpha = 0.74;
      c.fillStyle = p.void;
      c.fillRect(0, 0, S, S);
    });
    const plain = paintFar(FAR.plain, p);
    paintFar(FAR.purple, { ...p, shade: '#1c0b3c', mid: p.accentDark, glow: p.accent, highlight: p.accentLight });
    const near = texture(scene, 'scenery-wall-near', S, S, (c) => {
      c.globalAlpha = 0.22;
      for (const [x, y, r, w] of [[260, 300, 210, 7], [740, 640, 240, 9], [800, 190, 90, 5], [240, 800, 120, 5]] as const) {
        c.fillStyle = p.shade;
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fill();
        goldRing(c, p, x, y, r, w);
      }
    });
    const layer = (key: string, scroll: number, depth: number): Phaser.GameObjects.TileSprite =>
      scene.add
        .tileSprite(b.x + b.w / 2, b.y + b.h / 2, b.w + MARGIN * 2, b.h + MARGIN * 2, key)
        .setScrollFactor(scroll)
        .setDepth(depth);
    this.far = layer(plain, 0.25, -20);
    this.near = layer(near, 0.5, -19);
  }

  setVisible(on: boolean, purple = true): void {
    this.far.setVisible(on).setTexture(purple ? FAR.purple : FAR.plain);
    this.near.setVisible(on);
  }

  update(): void {
    // Phaser's scroll factors do the moving.
  }
}
