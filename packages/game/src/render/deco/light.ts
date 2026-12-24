import { contains, type Polygon } from './edges.js';

/** Pure light and shadow maths for the level's baked light map. Everything is in pixels. */

export interface Light {
  readonly x: number;
  readonly y: number;
  /** Distance at which it has faded to nothing. */
  readonly radius: number;
  readonly strength: number;
}

export interface Area {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Side of an occluder cell, and how far apart a ray looks for them. */
const CELL = 4, STEP = 6;
/** How far light soaks into solid ground, so surfaces are lit instead of black from the very edge. */
const SOAK = 42;

export type Occluder = (x: number, y: number) => boolean;

/** Fast "is this point solid" lookup for the given shapes. */
export function occluder(polys: readonly Polygon[], area: Area): Occluder {
  const w = Math.ceil(area.w / CELL), h = Math.ceil(area.h / CELL);
  const solid = new Uint8Array(w * h);
  for (const poly of polys) {
    const xs = poly.map((p) => p[0] - area.x), ys = poly.map((p) => p[1] - area.y);
    const x1 = Math.min(w, Math.ceil(Math.max(...xs) / CELL)), y1 = Math.min(h, Math.ceil(Math.max(...ys) / CELL));
    for (let cy = Math.max(0, Math.floor(Math.min(...ys) / CELL)); cy < y1; cy++) {
      for (let cx = Math.max(0, Math.floor(Math.min(...xs) / CELL)); cx < x1; cx++) {
        if (contains(poly, area.x + (cx + 0.5) * CELL, area.y + (cy + 0.5) * CELL)) solid[cy * w + cx] = 1;
      }
    }
  }
  return (x, y) => {
    const cx = Math.floor((x - area.x) / CELL), cy = Math.floor((y - area.y) / CELL);
    return cx >= 0 && cy >= 0 && cx < w && cy < h && solid[cy * w + cx] === 1;
  };
}

/** How much of a light reaches a point: fades with distance, and quickly inside anything solid on the way. */
export function lightAt(light: Light, isSolid: Occluder, x: number, y: number): number {
  const dx = x - light.x, dy = y - light.y, d = Math.hypot(dx, dy);
  if (d >= light.radius) return 0;
  const n = Math.ceil(d / STEP);
  let through = 0;
  for (let i = 1; i <= n; i++) if (isSolid(light.x + (dx * i) / n, light.y + (dy * i) / n)) through += d / n;
  const fall = 1 - (d / light.radius) ** 2;
  return light.strength * fall * fall * Math.exp(-through / SOAK);
}

/** Total light at each texel of a map covering `area`, with texels `texel` px wide. Row by row. */
export function bakeLight(lights: readonly Light[], isSolid: Occluder, area: Area, texel: number): { w: number; h: number; values: Float32Array } {
  const w = Math.ceil(area.w / texel), h = Math.ceil(area.h / texel);
  const values = new Float32Array(w * h);
  for (const l of lights) {
    const x0 = Math.max(0, Math.floor((l.x - l.radius - area.x) / texel)), x1 = Math.min(w, Math.ceil((l.x + l.radius - area.x) / texel));
    const y0 = Math.max(0, Math.floor((l.y - l.radius - area.y) / texel)), y1 = Math.min(h, Math.ceil((l.y + l.radius - area.y) / texel));
    for (let ty = y0; ty < y1; ty++) {
      for (let tx = x0; tx < x1; tx++) {
        values[ty * w + tx]! += lightAt(l, isSolid, area.x + (tx + 0.5) * texel, area.y + (ty + 0.5) * texel);
      }
    }
  }
  return { w, h, values };
}
