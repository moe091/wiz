import Phaser from 'phaser';
import type { CompiledMap, Solid } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { exposedEdges, type Polygon, type Segment } from '../deco/edges.js';
import { fillPattern, goldGradient, goldRing, sphere, type Ctx, type Materials } from '../deco/materials.js';
import type { DecoPalette } from '../deco/palette.js';
import { toPx } from '../draw.js';
import type { Terrain } from './Terrain.js';

/** Static terrain is painted in cells this big (world px), cropped to what's in them. */
const CELL = 1024;
/** Texture pixels per world pixel. */
const STATIC_RES = 1.5, MOVING_RES = 2;
/** Cells overlap by this much so no seam shows between them. A whole number of texture pixels at STATIC_RES. */
const BLEED = 2;

const DEPTH = { static: 0, moving: 1 };

interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

interface Piece {
  readonly solid: Solid;
  readonly poly: Polygon;
  readonly box: Box;
  /** Outline parts next to open air. */
  readonly edges: readonly Segment[];
}

/**
 * Terrain in the deco style: plain dark green with gold along every edge you can
 * touch. Nothing is drawn outside a solid's collision shape, so what you see
 * is what you stand on. Moving solids are gold-framed; one-way platforms are
 * thin gold rails.
 */
export class DecoTerrain implements Terrain {
  private readonly moving = new Map<number, { image: Phaser.GameObjects.Image; x: number; y: number }>();

  constructor(private readonly scene: Phaser.Scene, map: CompiledMap, private readonly materials: Materials) {
    const polys = map.solids.map((s) => polygonOf(s));
    const blocks = (s: Solid): boolean => !s.path && !s.oneWay;
    const pieces = map.solids.map((solid, i): Piece => {
      const others = blocks(solid) ? polys.filter((_, k) => k !== i && blocks(map.solids[k]!)) : [];
      return { solid, poly: polys[i]!, box: boxOf(solid), edges: exposedEdges(polys[i]!, others) };
    });
    this.paintStatics(pieces.filter((p) => !p.solid.path));
    for (const piece of pieces) {
      if (!piece.solid.path) continue;
      const image = this.paint(`terrain-moving-${piece.solid.index}`, piece.box, MOVING_RES, (ctx) => this.drawMoving(ctx, piece));
      image.setDepth(DEPTH.moving);
      this.moving.set(piece.solid.index, { image, x: piece.box.x0, y: piece.box.y0 });
    }
  }

  update(view: RenderView): void {
    for (const [i, m] of this.moving) {
      const o = view.solidOffsets.get(i);
      if (o) m.image.setPosition(m.x + o.x, m.y + o.y);
    }
  }

  private paintStatics(pieces: readonly Piece[]): void {
    const x0 = Math.min(...pieces.map((p) => p.box.x0)), y0 = Math.min(...pieces.map((p) => p.box.y0));
    const x1 = Math.max(...pieces.map((p) => p.box.x1)), y1 = Math.max(...pieces.map((p) => p.box.y1));
    for (let y = y0; y < y1; y += CELL) {
      for (let x = x0; x < x1; x += CELL) {
        const cell: Box = { x0: x - BLEED, y0: y - BLEED, x1: x + CELL + BLEED, y1: y + CELL + BLEED };
        const inside = pieces.filter((p) => overlaps(p.box, cell));
        if (inside.length === 0) continue;
        const crop: Box = {
          x0: Math.max(cell.x0, Math.min(...inside.map((p) => p.box.x0))),
          y0: Math.max(cell.y0, Math.min(...inside.map((p) => p.box.y0))),
          x1: Math.min(cell.x1, Math.max(...inside.map((p) => p.box.x1))),
          y1: Math.min(cell.y1, Math.max(...inside.map((p) => p.box.y1))),
        };
        this.paint(`terrain-${x}-${y}`, crop, STATIC_RES, (ctx) => {
          this.drawGround(ctx, inside.filter((p) => !p.solid.oneWay));
          for (const p of inside) if (p.solid.oneWay) this.drawRail(ctx, p.box);
        }).setDepth(DEPTH.static);
      }
    }
  }

  /** Paints a world-space box into a texture and places it there. */
  private paint(key: string, box: Box, res: number, draw: (ctx: Ctx) => void): Phaser.GameObjects.Image {
    const { textures } = this.scene;
    if (textures.exists(key)) textures.remove(key);
    const texture = textures.createCanvas(key, Math.ceil((box.x1 - box.x0) * res), Math.ceil((box.y1 - box.y0) * res))!;
    const ctx = texture.getContext();
    ctx.scale(res, res);
    ctx.translate(-box.x0, -box.y0);
    draw(ctx);
    texture.refresh();
    return this.scene.add.image(box.x0, box.y0, key).setOrigin(0).setScale(1 / res);
  }

  private drawGround(ctx: Ctx, pieces: readonly Piece[]): void {
    if (pieces.length === 0) return;
    const m = this.materials;
    ctx.save();
    ctx.beginPath();
    for (const p of pieces) trace(ctx, p.poly);
    ctx.clip();
    // One fill for all, so no hairline shows where neighbours meet.
    ctx.fillStyle = fillPattern(ctx, m.ground);
    ctx.fill();
    trim(ctx, m.palette, pieces.flatMap((p) => p.edges));
    ctx.restore();
  }

  /** One-way platform: a gold rail on a slim green strip. */
  private drawRail(ctx: Ctx, b: Box): void {
    const { palette: p } = this.materials, w = b.x1 - b.x0, h = b.y1 - b.y0;
    const rail = Math.min(5, h * 0.5);
    ctx.fillStyle = fillPattern(ctx, this.materials.ribs);
    ctx.fillRect(b.x0, b.y0, w, h);
    const g = ctx.createLinearGradient(0, b.y0, 0, b.y0 + rail);
    g.addColorStop(0, p.goldLight);
    g.addColorStop(0.5, p.gold);
    g.addColorStop(1, p.goldDark);
    ctx.fillStyle = g;
    ctx.fillRect(b.x0, b.y0, w, rail);
    ctx.fillStyle = p.goldDark;
    ctx.fillRect(b.x0, b.y1 - 1, w, 1);
  }

  /** Moving solid: polished gold frame, green inlay, and a sphere if there's room. */
  private drawMoving(ctx: Ctx, piece: Piece): void {
    const { box: b } = piece, m = this.materials, w = b.x1 - b.x0, h = b.y1 - b.y0;
    if (piece.solid.oneWay) return this.drawRail(ctx, b);
    ctx.save();
    ctx.beginPath();
    trace(ctx, piece.poly);
    ctx.clip();
    ctx.fillStyle = goldGradient(ctx, m.palette, b.x0, b.y0, w, h);
    ctx.fillRect(b.x0, b.y0, w, h);
    const inset = Math.min(7, h * 0.28);
    if (piece.solid.shape.isBox) {
      ctx.fillStyle = fillPattern(ctx, m.ribs);
      ctx.fillRect(b.x0 + inset, b.y0 + inset, w - inset * 2, h - inset * 2);
    }
    if (Math.min(w, h) >= 60) {
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, r = Math.min(w, h) * 0.21;
      goldRing(ctx, m.palette, cx, cy, r * 1.6, 5);
      sphere(ctx, m.palette, cx, cy, r);
    }
    ctx.strokeStyle = m.palette.goldLight;
    ctx.lineWidth = 2;
    ctx.beginPath();
    trace(ctx, piece.poly);
    ctx.stroke();
    ctx.restore();
  }
}

/** Gold edging with a plain dark band behind it, so surfaces stand out from busy textures. Clip to the shape first. */
function trim(ctx: Ctx, p: DecoPalette, edges: readonly Segment[]): void {
  ctx.lineCap = 'round';
  // Lines are centred on the edge and half of each is clipped away.
  for (const [color, visible, alpha] of [
    [p.shade, 22, 0.35], [p.shade, 15, 0.55], [p.dark, 10, 1], [p.goldDark, 6, 1], [p.gold, 4.5, 1], [p.goldLight, 1.6, 1],
  ] as const) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = visible * 2;
    ctx.beginPath();
    for (const e of edges) {
      ctx.moveTo(e.x0, e.y0);
      ctx.lineTo(e.x1, e.y1);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function trace(ctx: Ctx, poly: Polygon): void {
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function polygonOf(s: Solid): Polygon {
  const out: [number, number][] = [];
  for (let i = 0; i < s.shape.verts.length; i += 2) out.push([toPx(s.shape.verts[i]!), toPx(s.shape.verts[i + 1]!)]);
  return out;
}

function boxOf(s: Solid): Box {
  return { x0: toPx(s.shape.minX), y0: toPx(s.shape.minY), x1: toPx(s.shape.maxX), y1: toPx(s.shape.maxY) };
}

const overlaps = (a: Box, b: Box): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
