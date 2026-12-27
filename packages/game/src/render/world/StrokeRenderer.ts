import Phaser from 'phaser';
import { dropDelay, type SpellDef } from '@wiz/sim';
import type { RenderView, StrokePose, Vec } from '../../core/RenderView.js';
import type { Fire } from '../Fire.js';
import { spellLook } from '../spellLooks.js';
import { diamondTexture } from '../textures.js';

/** Over the level, so it can be seen inside a platform; behind the players (10). */
const DEPTH = 9;
/** Pieces each stretch between two points of the path is drawn in, to round off its corners. */
const SMOOTH = 5;
/** Light around the line, widest and faintest first: width in px, strength, and whether it is in the bright colour. */
const PASSES = [[13, 0.1, false], [6, 0.3, false], [2, 0.95, true]] as const;
/** A thread winding around the line: how far it strays, and how tightly it winds (px). */
const THREAD = { sway: 5, turn: 11, alpha: 0.45 };
const GEM = 34;
/** Ticks. */
const FADE = { line: 14, gem: 12, cancelled: 12 };
const GEM_POP = { every: 0.6, for: 6 };
/** Strength of the gems while drawing. They show that, and where, letting go would cast it. */
const PREVIEW = 0.6;

interface Stroke {
  pose: StrokePose;
  readonly gems: Phaser.GameObjects.Image[];
  /** Ticks the gems have been out. */
  shown: number;
  /** Ticks since it left the state. */
  gone: number;
}

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

/**
 * Spells being drawn: a glowing line that follows the pointer, with a
 * gem at every point something will fall from. Once cast, they go out one after the other as it
 * does.
 */
export class StrokeRenderer {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly strokes = new Map<string, Stroke>();

  constructor(private readonly scene: Phaser.Scene, private readonly fire: Fire) {
    this.g = scene.add.graphics().setDepth(DEPTH).setBlendMode(Phaser.BlendModes.ADD);
  }

  update(view: RenderView, frameMs: number, timeMs: number): void {
    this.g.clear();
    const ticks = (frameMs * 60) / 1000;
    for (const s of this.strokes.values()) {
      s.gone += ticks;
      s.shown = s.pose.drops.length > 0 ? s.shown + ticks : 0;
    }
    for (const pose of view.strokes) {
      const s = this.strokes.get(pose.key);
      if (s) Object.assign(s, { pose, gone: 0 });
      else this.strokes.set(pose.key, { pose, gems: [], shown: 0, gone: 0 });
    }
    for (const [key, s] of this.strokes) {
      const def = view.spells[s.pose.spell];
      if (def && s.gone < Math.max(FADE.line, FADE.gem, FADE.cancelled)) {
        this.draw(s, def, timeMs);
      } else {
        for (const gem of s.gems) gem.destroy();
        this.strokes.delete(key);
      }
    }
  }

  private draw(s: Stroke, def: SpellDef, timeMs: number): void {
    const { pose, gone } = s, look = spellLook(pose.spell), drawing = pose.sinceCast < 0;
    // Once out of the state it keeps fading by itself.
    const since = pose.sinceCast + gone, strength = drawing ? 1 - clamp01(gone / FADE.cancelled) : 1;
    /** How bright the line is at a fraction of its length: it goes out behind the falling projectiles. */
    const light = (at: number): number =>
      drawing ? strength : 1 - clamp01((since - dropDelay(def, Math.floor(at * (def.drawCount - 1)))) / FADE.line);

    const line = smooth(pose.path), length = line.at(-1)?.at ?? 0;
    const flare = drawing ? 1 : 1 + 0.8 * (1 - clamp01(since / 10)); // the moment it is cast
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!, alpha = light(length ? b.at / length : 0);
      if (alpha <= 0) continue;
      for (const [width, strong, bright] of PASSES) {
        this.g.lineStyle(width * flare, bright ? look.core : look.glow, strong * alpha).lineBetween(a.x, a.y, b.x, b.y);
      }
      for (const side of [1, -1]) {
        const p = strayed(a, side, timeMs), q = strayed(b, side, timeMs);
        this.g.lineStyle(1.2, look.glow, THREAD.alpha * alpha).lineBetween(p.x, p.y, q.x, q.y);
      }
      if (gone === 0 && Math.random() < 0.012 * alpha) this.fire.sparks(pose.spell, b.x, b.y, 1, 4);
    }
    const tip = pose.path.at(-1);
    if (drawing && gone === 0 && tip) this.fire.sparks(pose.spell, tip.x, tip.y, 1, 5);

    pose.drops.forEach((at, i) => {
      const gem = (s.gems[i] ??= this.scene.add.image(at.x, at.y, diamondTexture(this.scene))
        .setDepth(DEPTH).setTint(look.core).setBlendMode(Phaser.BlendModes.ADD));
      const pop = Phaser.Math.Easing.Back.Out(clamp01((s.shown - i * GEM_POP.every) / GEM_POP.for), 2.5);
      const out = drawing ? 0 : clamp01((since - dropDelay(def, i)) / FADE.gem), pulse = 1 + 0.06 * Math.sin(timeMs / 90 + i);
      const size = GEM * pop * pulse * (1 + 0.9 * out);
      gem.setPosition(at.x, at.y).setDisplaySize(size, size).setAlpha(drawing ? PREVIEW * strength : 1 - out);
    });
  }
}

interface LinePoint extends Vec {
  /** Distance from the start, px. */
  readonly at: number;
  /** Unit normal. */
  readonly nx: number;
  readonly ny: number;
}

/** A curve through all points of a path (Catmull-Rom). */
function smooth(path: readonly Vec[]): LinePoint[] {
  const out: LinePoint[] = [];
  const add = (x: number, y: number): void => {
    const last = out.at(-1), dx = x - (last?.x ?? x), dy = y - (last?.y ?? y), d = Math.hypot(dx, dy);
    if (!last) out.push({ x, y, at: 0, nx: 0, ny: 0 });
    else if (d > 0.01) out.push({ x, y, at: last.at + d, nx: -dy / d, ny: dx / d });
  };
  path.forEach((p1, i) => {
    const p2 = path[i + 1];
    if (!p2) return add(p1.x, p1.y);
    const p0 = path[i - 1] ?? p1, p3 = path[i + 2] ?? p2;
    for (let k = 0; k < SMOOTH; k++) {
      const t = k / SMOOTH;
      add(Phaser.Math.Interpolation.CatmullRom([p0.x, p1.x, p2.x, p3.x], (1 + t) / 3), Phaser.Math.Interpolation.CatmullRom([p0.y, p1.y, p2.y, p3.y], (1 + t) / 3));
    }
  });
  return out;
}

function strayed(p: LinePoint, side: number, timeMs: number): Vec {
  const by = side * THREAD.sway * Math.sin(p.at / THREAD.turn - timeMs / 130);
  return { x: p.x + p.nx * by, y: p.y + p.ny * by };
}
