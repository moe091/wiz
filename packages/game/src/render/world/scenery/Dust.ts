import Phaser from 'phaser';
import type { RenderView } from '../../../core/RenderView.js';
import { occluder, type Occluder } from '../../deco/light.js';
import { mapBounds, solidPolygon } from '../../draw.js';
import { DUST_COLORS, type DustColor } from './look.js';
import { glowTexture } from '../../textures.js';
import type { Scenery, SceneryContext, Visible } from './Scenery.js';

const COUNT = 100;
/** Specks live in a box this big around the camera and wrap from one side to the other. */
const FIELD = { w: 2200, h: 1600 };

const wrap = (v: number, size: number): number => ((v % size) + size) % size;

/** Slow specks floating in the air. They glow by themselves: drawn over the level's darkness, but never over solid ground. */
export class Dust implements Scenery {
  private readonly specks: { x: number; y: number; vx: number; vy: number; near: number; phase: number; image: Phaser.GameObjects.Image }[] = [];
  private readonly inGround: Occluder;

  constructor(ctx: SceneryContext) {
    const { scene, map } = ctx;
    this.inGround = occluder(map.solids.filter((s) => !s.path && !s.oneWay).map(solidPolygon), mapBounds(map));
    for (let i = 0; i < COUNT; i++) {
      const near = 0.5 + 0.5 * Math.random(); // 1: level with the players; less: further back, smaller, slower
      const size = 6 + 8 * near;
      this.specks.push({
        x: Math.random() * FIELD.w, y: Math.random() * FIELD.h, near, phase: Math.random() * Math.PI * 2,
        vx: (Math.random() - 0.5) * 14, vy: -4 - Math.random() * 9,
        image: scene.add.image(0, 0, glowTexture(scene)).setDepth(5).setBlendMode(Phaser.BlendModes.ADD).setDisplaySize(size, size),
      });
    }
  }

  /** Specks are white until this is called. */
  setColor(color: DustColor): void {
    const tints = DUST_COLORS[color];
    this.specks.forEach((s, i) => s.image.setTint(tints[i % tints.length]!));
  }

  update(_view: RenderView, v: Visible, timeMs: number): void {
    const t = timeMs / 1000;
    for (const s of this.specks) {
      const x = wrap(s.x + s.vx * t + 12 * Math.sin(t * 0.5 + s.phase) - v.x * s.near, FIELD.w) - FIELD.w / 2;
      const y = wrap(s.y + s.vy * t - v.y * s.near, FIELD.h) - FIELD.h / 2;
      s.image.setPosition(v.x + x, v.y + y).setVisible(!this.inGround(v.x + x, v.y + y)).setAlpha(s.near * (0.6 + 0.3 * Math.sin(t * 0.9 + s.phase)));
    }
  }
}
