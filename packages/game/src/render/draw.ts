import Phaser from 'phaser';
import { SUBPX, type CompiledMap, type Solid } from '@wiz/sim';
import type { Polygon } from './deco/edges.js';

/** Sim units -> pixels. */
export const toPx = (u: number): number => u / SUBPX;

export function polygonPoints(verts: readonly number[], ox = 0, oy = 0): Phaser.Math.Vector2[] {
  const pts: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < verts.length; i += 2) pts.push(new Phaser.Math.Vector2(toPx(verts[i]!) + ox, toPx(verts[i + 1]!) + oy));
  return pts;
}

/** A solid's outline in pixels, at its rest position. */
export function solidPolygon(s: Solid): Polygon {
  const out: [number, number][] = [];
  for (let i = 0; i < s.shape.verts.length; i += 2) out.push([toPx(s.shape.verts[i]!), toPx(s.shape.verts[i + 1]!)]);
  return out;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Bounding box of all solids in pixels (kinematic ones at their rest position). */
export function mapBounds(map: CompiledMap): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of map.solids) {
    x0 = Math.min(x0, toPx(s.shape.minX));
    y0 = Math.min(y0, toPx(s.shape.minY));
    x1 = Math.max(x1, toPx(s.shape.maxX));
    y1 = Math.max(y1, toPx(s.shape.maxY));
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const PLAYER_COLORS = [0xbf616a, 0x5e81ac, 0xd08770, 0xa3be8c, 0xb48ead, 0xebcb8b, 0x88c0d0, 0x8fbcbb];

/** A stronger version of a colour, for light in it, optionally with its hue shifted (1: all the way round). */
export function vivid(color: number, hueShift = 0): number {
  const { h, s } = Phaser.Display.Color.IntegerToColor(color);
  const hue = (((h + hueShift) % 1) + 1) % 1;
  return (Phaser.Display.Color.HSVToRGB(hue, Math.min(1, s * 1.5 + 0.15), 1) as Phaser.Types.Display.ColorObject).color!;
}

export const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
