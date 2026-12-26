import Phaser from 'phaser';
import type { RenderView } from '../../../core/RenderView.js';
import { findPits, type Pit } from '../../deco/edges.js';
import { solidPolygon } from '../../draw.js';
import { glowTexture, texture } from '../../textures.js';
import { hex, type SceneryContext, type Switchable, type Visible } from './Scenery.js';

/** How far above the rim the light reaches, and how far it spreads sideways up there (px). */
const RISE = 420, SPREAD = 130;
/** Painted small and stretched: it's all soft gradients. */
const RES = 0.25;
const MOTES = 16;

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

interface Mote {
  readonly pit: Pit;
  readonly image: Phaser.GameObjects.Image;
  readonly x: number;
  readonly phase: number;
  readonly seconds: number;
}

/** Purple haze rising out of every pit, fading as it climbs, with a few sparks drifting up in it. */
export class PitLight implements Switchable {
  private readonly hazes: { a: Phaser.GameObjects.Image; b: Phaser.GameObjects.Image }[] = [];
  private readonly motes: Mote[] = [];
  private on = true;

  constructor({ scene, map, materials: { palette: p } }: SceneryContext) {
    const ground = map.solids.filter((s) => !s.path && !s.oneWay).map(solidPolygon);
    findPits(ground).forEach((pit, i) => {
      const add = (streaks: boolean): Phaser.GameObjects.Image =>
        scene.add
          .image(pit.x0 - SPREAD, pit.floor - pit.depth - RISE, hazeTexture(scene, `scenery-haze-${i}-${streaks}`, pit, streaks))
          .setOrigin(0)
          .setScale(1 / RES)
          .setTint(hex(p.accent))
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDepth(-4);
      this.hazes.push({ a: add(false), b: add(true) });
      for (let k = 0; k < MOTES; k++) {
        const size = 5 + Math.random() * 7;
        const image = scene.add.image(0, 0, glowTexture(scene)).setDepth(-3).setTint(hex(p.accentLight)).setBlendMode(Phaser.BlendModes.ADD).setDisplaySize(size, size);
        this.motes.push({ pit, image, x: Math.random(), phase: Math.random(), seconds: 7 + Math.random() * 8 });
      }
    });
  }

  setVisible(on: boolean): void {
    this.on = on;
    for (const h of this.hazes) for (const o of [h.a, h.b]) o.setVisible(on);
    for (const m of this.motes) m.image.setVisible(on);
  }

  update(_view: RenderView, _visible: Visible, timeMs: number): void {
    if (!this.on) return;
    const t = timeMs / 1000;
    for (const { a, b } of this.hazes) {
      a.setAlpha(0.46 + 0.04 * Math.sin(t * 0.7));
      b.setAlpha(0.2 + 0.1 * Math.sin(t * 0.45 + 2));
    }
    for (const { pit, image, x, phase, seconds } of this.motes) {
      const life = (t / seconds + phase) % 1;
      const wide = pit.x1 - pit.x0 - 30;
      image
        .setPosition(pit.x0 + 15 + x * wide + 14 * Math.sin(t * 0.8 + phase * 9), pit.floor - life * (pit.depth + RISE * 0.7))
        .setAlpha(0.8 * Math.sin(life * Math.PI));
    }
  }
}

/** White haze (tinted later): full width inside the pit, widening and dissolving above its rim. */
function hazeTexture(scene: Phaser.Scene, key: string, pit: Pit, streaks: boolean): string {
  const width = pit.x1 - pit.x0, w = Math.ceil((width + SPREAD * 2) * RES), h = Math.ceil((pit.depth + RISE) * RES);
  return texture(scene, key, w, h, (c) => {
    const data = c.createImageData(w, h);
    for (let py = 0; py < h; py++) {
      const up = pit.depth + RISE - (py + 0.5) / RES; // height above the pit's floor
      const above = Math.max(0, up - pit.depth) / RISE;
      const fade = Math.pow(1 - up / (pit.depth + RISE), 1.7);
      const half = width / 2 + SPREAD * Math.min(1, above * 1.4);
      // Edges: crisp at the walls; above the rim they blur outwards and inwards alike, so no outline shows.
      const soft = Math.min(half, 2 + (half - width / 2) * 2.4);
      for (let px = 0; px < w; px++) {
        const dx = (px + 0.5) / RES - SPREAD - width / 2;
        let a = fade * smooth((half - Math.abs(dx)) / soft);
        if (streaks) {
          const s = dx / (half / (width / 2)); // shafts fan out with the haze
          a *= 0.5 + 0.5 * Math.sin(s / 11) * Math.sin(s / 27 + 1);
        }
        const i = (py * w + px) * 4;
        data.data[i] = data.data[i + 1] = data.data[i + 2] = 255;
        data.data[i + 3] = Math.round(255 * a);
      }
    }
    c.putImageData(data, 0, 0);
  });
}
