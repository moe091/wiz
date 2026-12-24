import type { DecoPalette } from './palette.js';

/**
 * Paints the deco surfaces with plain canvas 2D, so the level needs no art
 * files and recolours with the palette. Tiles repeat seamlessly.
 */
export type Ctx = CanvasRenderingContext2D;

export interface Materials {
  readonly palette: DecoPalette;
  /** Vertical rounded ribs. */
  readonly ribs: HTMLCanvasElement;
  /** What terrain is made of: plain leather with a few quiet shapes. */
  readonly ground: HTMLCanvasElement;
}

/** Large, so the few shapes in it don't visibly repeat on one screen. */
const GROUND_SIZE = 2048;

export function makeCanvas(w: number, h: number, paint: (ctx: Ctx) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  paint(c.getContext('2d')!);
  return c;
}

/** Small seeded generator, so the level looks the same for everyone, every time. */
export function random(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Runs draw at every offset a tile's content can wrap around to. */
export function wrapped(ctx: Ctx, size: number, draw: () => void): void {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      ctx.save();
      ctx.translate(dx, dy);
      draw();
      ctx.restore();
    }
  }
}

interface RibOptions {
  readonly vertical?: boolean;
  readonly period?: number;
  /** Colours across one rib. */
  readonly stops?: readonly (readonly [number, string])[];
}

/** Rounded ribs, green unless given other colours. */
export function ribTile(p: DecoPalette, { vertical = true, period = 12, stops }: RibOptions = {}): HTMLCanvasElement {
  return makeCanvas(vertical ? period : 8, vertical ? 8 : period, (ctx) => {
    const g = vertical ? ctx.createLinearGradient(0, 0, period, 0) : ctx.createLinearGradient(0, 0, 0, period);
    const colors = stops ?? [[0, p.shade], [0.22, p.dark], [0.5, p.bright], [0.62, p.mid], [1, p.shade]] as const;
    for (const [at, color] of colors) g.addColorStop(at, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, period, period);
  });
}

export function leatherTile(p: DecoPalette): HTMLCanvasElement {
  const size = 256, rnd = random(3);
  return makeCanvas(size, size, (ctx) => {
    ctx.fillStyle = p.dark;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * size, y = rnd() * size, w = 1 + rnd() * 2;
      ctx.globalAlpha = 0.05 + rnd() * 0.12;
      ctx.fillStyle = rnd() < 0.5 ? p.shade : p.bright;
      ctx.fillRect(x, y, w, 1);
    }
  });
}

/** Metallic gold, lit from the top left of the given box. */
export function goldGradient(ctx: Ctx, p: DecoPalette, x: number, y: number, w: number, h: number): CanvasGradient {
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, p.goldLight);
  g.addColorStop(0.3, p.gold);
  g.addColorStop(0.6, p.goldDark);
  g.addColorStop(0.82, p.gold);
  g.addColorStop(1, p.goldDark);
  return g;
}

export function goldRing(ctx: Ctx, p: DecoPalette, x: number, y: number, r: number, width: number): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = width * 1.6;
  ctx.shadowOffsetY = width * 0.6;
  ctx.strokeStyle = goldGradient(ctx, p, x - r, y - r, r * 2, r * 2);
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Shiny ball. */
export function sphere(ctx: Ctx, p: DecoPalette, x: number, y: number, r: number): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = r * 0.5;
  ctx.shadowOffsetY = r * 0.25;
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.05, x, y, r);
  g.addColorStop(0, p.highlight);
  g.addColorStop(0.25, p.glow);
  g.addColorStop(0.7, p.mid);
  g.addColorStop(1, p.shade);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function fillPattern(ctx: Ctx, tile: HTMLCanvasElement): CanvasPattern {
  return ctx.createPattern(tile, 'repeat')!;
}

/** Plain leather, with a disc or ring here and there so long stretches aren't blank. */
function groundTile(p: DecoPalette): HTMLCanvasElement {
  const S = GROUND_SIZE;
  return makeCanvas(S, S, (ctx) => {
    ctx.fillStyle = fillPattern(ctx, leatherTile(p));
    ctx.fillRect(0, 0, S, S);
    const ring = (x: number, y: number, r: number, width: number, alpha: number): void =>
      wrapped(ctx, S, () => {
        ctx.globalAlpha = alpha;
        goldRing(ctx, p, x, y, r, width);
      });
    /** A shallow disc, barely lighter than the leather, with a thin rim. */
    const disc = (x: number, y: number, r: number): void => {
      wrapped(ctx, S, () => {
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = p.mid;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      });
      ring(x, y, r, 3, 0.55);
    };
    // Rows close enough that any thick piece of ground crosses one, each shifted from the last.
    const rows = 4;
    for (let row = 0; row < rows; row++) {
      const at = (dx: number): number => (row * 620 + dx) % S, y = (S / rows) * (row + 0.1);
      disc(at(270), y + 30, 95);
      ring(at(365), y + 105, 42, 2, 0.4);
      disc(at(960), y - 40, 46);
      wrapped(ctx, S, () => sphere(ctx, p, at(960), y - 40, 20));
      ring(at(1580), y + 20, 120, 3, 0.45);
      ring(at(1580), y + 20, 100, 1.5, 0.35);
    }
  });
}

export function createMaterials(palette: DecoPalette): Materials {
  return { palette, ribs: ribTile(palette), ground: groundTile(palette) };
}
