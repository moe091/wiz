import Phaser from 'phaser';
import type { CompiledMap } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { polygonPoints } from '../draw.js';

const COLORS = { solid: 0x3b4252, solidEdge: 0x5e6a82, oneWay: 0x2a9d8f, kinematic: 0xd08770, kinematicOneWay: 0xebcb8b };

/**
 * Terrain as flat-coloured collision polygons: static ones drawn once,
 * moving ones repositioned every frame. Stands in until maps have art.
 */
export class TerrainRenderer {
  private readonly kinematic = new Map<number, Phaser.GameObjects.Graphics>();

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
  }

  update(view: RenderView): void {
    for (const [i, g] of this.kinematic) {
      const o = view.solidOffsets.get(i);
      if (o) g.setPosition(o.x, o.y);
    }
  }
}
