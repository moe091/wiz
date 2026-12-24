import { fillPattern, goldGradient, makeCanvas, random, ribTile, sphere, wrapped, type Ctx } from './materials.js';
import type { DecoPalette } from './palette.js';

export const RELIEF_SIZE = 1024;

function pebbleTile(p: DecoPalette): HTMLCanvasElement {
  // Divides RELIEF_SIZE, and an even number of staggered rows, so it repeats without a seam.
  const size = 256, count = 26, cell = size / count, rnd = random(7);
  return makeCanvas(size, size, (ctx) => {
    ctx.fillStyle = p.shade;
    ctx.fillRect(0, 0, size, size);
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        const x = (col + 0.5 + (row % 2) * 0.5 + (rnd() - 0.5) * 0.35) * cell, y = (row + 0.5 + (rnd() - 0.5) * 0.35) * cell;
        const r = cell * (0.42 + rnd() * 0.14);
        wrapped(ctx, size, () => {
          const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r);
          g.addColorStop(0, p.bright);
          g.addColorStop(0.55, p.mid);
          g.addColorStop(1, p.shade);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }
  });
}

function facetTile(p: DecoPalette): HTMLCanvasElement {
  const cell = 32, n = 6, rnd = random(21);
  return makeCanvas(cell * n, cell * n, (ctx) => {
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const x = c * cell, y = r * cell;
        const mx = x + cell * (0.35 + rnd() * 0.3), my = y + cell * (0.35 + rnd() * 0.3);
        const corners = [[x, y], [x + cell, y], [x + cell, y + cell], [x, y + cell]] as const;
        // Each cell is a low pyramid lit from the top left.
        [p.glow, p.mid, p.shade, p.bright].forEach((color, i) => {
          const a = corners[i]!, b = corners[(i + 1) % 4]!;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.lineTo(mx, my);
          ctx.closePath();
          ctx.fill();
        });
        ctx.globalAlpha = 0.3 + rnd() * 0.35;
        ctx.fillStyle = p.dark;
        ctx.fillRect(x, y, cell, cell);
        ctx.globalAlpha = 1;
      }
    }
  });
}

function marbleTile(p: DecoPalette): HTMLCanvasElement {
  const size = 256, rnd = random(12);
  return makeCanvas(size, size, (ctx) => {
    ctx.fillStyle = p.mid;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 26; i++) {
      let x = rnd() * size, y = rnd() * size;
      const pts: [number, number][] = [[x, y]];
      for (let k = 0; k < 7; k++) {
        x += 10 + rnd() * 18;
        y -= 4 + rnd() * 16;
        pts.push([x, y]);
      }
      const width = 0.6 + rnd() * (i % 4 === 0 ? 9 : 1.6), alpha = width > 3 ? 0.14 : 0.32;
      const color = i % 3 === 0 ? p.shade : p.glow;
      wrapped(ctx, size, () => {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach(([a, b], k) => (k ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
        ctx.stroke();
      });
    }
  });
}

/**
 * Overlapping ribbed, pebbled, faceted and marble pieces with gold rims. Tiles seamlessly.
 * The marble and the spheres take their colours from their own palette.
 */
export function reliefTile(p: DecoPalette, leather: HTMLCanvasElement, accents: DecoPalette = p): HTMLCanvasElement {
  const S = RELIEF_SIZE;
  const ribs = ribTile(p), slats = ribTile(p, { vertical: false });
  const goldSlats = ribTile(p, {
    vertical: false, period: 16,
    stops: [[0, p.shade], [0.18, p.goldDark], [0.4, p.goldLight], [0.6, p.gold], [0.85, p.goldDark], [1, p.shade]],
  });
  const facets = facetTile(p), marble = marbleTile(accents);
  return makeCanvas(S, S, (ctx: Ctx) => {
    ctx.fillStyle = fillPattern(ctx, pebbleTile(p));
    ctx.fillRect(0, 0, S, S);

    /** One raised piece: casts a shadow, then gets its material and optional gold rim. */
    const piece = (tile: HTMLCanvasElement, trace: () => void, box: readonly [number, number, number, number], rim: number, angle = 0): void =>
      wrapped(ctx, S, () => {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.7)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
        ctx.fillStyle = p.dark;
        ctx.beginPath();
        trace();
        ctx.fill();
        ctx.restore();
        const pattern = fillPattern(ctx, tile);
        if (angle) pattern.setTransform(new DOMMatrix().rotate(angle));
        ctx.fillStyle = pattern;
        ctx.fill();
        if (rim) {
          ctx.strokeStyle = goldGradient(ctx, p, ...box);
          ctx.lineWidth = rim;
          ctx.stroke();
        }
      });
    const panel = (tile: HTMLCanvasElement, x: number, y: number, w: number, h: number, angle = 0): void =>
      piece(tile, () => ctx.rect(x, y, w, h), [x, y, w, h], 0, angle);
    const disc = (tile: HTMLCanvasElement, x: number, y: number, r: number, rim: number): void =>
      piece(tile, () => ctx.arc(x, y, r, 0, Math.PI * 2), [x - r, y - r, r * 2, r * 2], rim);

    panel(ribs, 0, 40, 250, 300);
    panel(leather, 250, 0, 190, 400);
    panel(facets, 560, 60, 224, 250);
    panel(ribs, 820, 0, 150, 420, 45);
    panel(ribs, 330, 420, 260, 270);
    panel(leather, 640, 430, 250, 330);
    panel(facets, 60, 560, 192, 320);
    panel(ribs, 420, 780, 330, 210, -45);
    panel(slats, 880, 560, 144, 300);
    panel(goldSlats, 780, 300, 48, 230);
    panel(goldSlats, 262, 770, 40, 190);
    disc(leather, 150, 180, 118, 6);
    disc(marble, 470, 250, 132, 16);
    disc(leather, 900, 330, 104, 5);
    disc(marble, 180, 520, 92, 12);
    disc(leather, 700, 620, 140, 6);
    disc(marble, 960, 800, 112, 14);
    disc(leather, 380, 900, 108, 5);
    disc(ribs, 690, 170, 62, 5);
    disc(slats, 480, 560, 58, 5);
    disc(ribs, 640, 910, 60, 5);
    for (const [x, y, r] of [[690, 170, 38], [480, 560, 36], [640, 910, 37]] as const) sphere(ctx, accents, x, y, r);
  });
}
