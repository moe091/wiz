import { MAX_COORD, ONE, assertInt, idiv, isqrt } from './fixed.js';

/**
 * Convex polygon with integer vertices, preprocessed for SAT tests against
 * axis-aligned boxes. Axis-aligned rectangles, rotated rectangles, triangles
 * and slopes are all just convex shapes; concave geometry must be split into
 * convex pieces when a map is built.
 */
export interface ConvexShape {
  /** Interleaved vertices [x0, y0, x1, y1, ...] in world units. */
  readonly verts: readonly number[];
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  /**
   * Separating axes that are not axis-aligned, as Q16 unit vectors
   * interleaved [nx0, ny0, nx1, ny1, ...]. Canonicalised so nx > 0.
   */
  readonly axes: readonly number[];
  /** The shape's projection on each axis, interleaved [min0, max0, ...]. */
  readonly proj: readonly number[];
  /** True when the shape is exactly its bounding box. */
  readonly isBox: boolean;
}

/** Minimum-translation contact: unit normal (Q16) pointing from the shape toward the box. */
export interface Contact {
  nx: number;
  ny: number;
  /** Penetration depth along the normal, in units * ONE. */
  depth: number;
}

/** 2^52: bound for squared lengths so isqrt input stays exact. */
const MAX_SQ = 4503599627370496;

export function boxShape(x: number, y: number, w: number, h: number): ConvexShape {
  if (w <= 0 || h <= 0) throw new RangeError('box must have positive size');
  return convexShape([x, y, x + w, y, x + w, y + h, x, y + h]);
}

export function convexShape(verts: readonly number[]): ConvexShape {
  if (verts.length < 6 || verts.length % 2 !== 0) throw new RangeError('need at least 3 vertices');
  const n = verts.length >> 1;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < verts.length; i++) {
    const v = verts[i]!;
    assertInt('vertex', v);
    if (Math.abs(v) > MAX_COORD) throw new RangeError(`vertex ${v} out of range`);
  }
  let winding = 0;
  for (let i = 0; i < n; i++) {
    const ax = verts[i * 2]!, ay = verts[i * 2 + 1]!;
    const bx = verts[((i + 1) % n) * 2]!, by = verts[((i + 1) % n) * 2 + 1]!;
    const cx = verts[((i + 2) % n) * 2]!, cy = verts[((i + 2) % n) * 2 + 1]!;
    const cross = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    if (cross === 0) throw new RangeError('polygon has collinear or duplicate vertices');
    const s = cross > 0 ? 1 : -1;
    if (winding === 0) winding = s;
    else if (s !== winding) throw new RangeError('polygon is not convex');
    minX = Math.min(minX, ax);
    minY = Math.min(minY, ay);
    maxX = Math.max(maxX, ax);
    maxY = Math.max(maxY, ay);
  }

  const axes: number[] = [];
  const proj: number[] = [];
  for (let i = 0; i < n; i++) {
    const ex = verts[((i + 1) % n) * 2]! - verts[i * 2]!;
    const ey = verts[((i + 1) % n) * 2 + 1]! - verts[i * 2 + 1]!;
    if (ex === 0 || ey === 0) continue; // covered by the bounding box test
    // Scale the edge up so isqrt keeps ~25 bits of precision on short edges.
    let sx = ex, sy = ey;
    while ((sx * sx + sy * sy) * 4 <= MAX_SQ) {
      sx *= 2;
      sy *= 2;
    }
    const len = isqrt(sx * sx + sy * sy);
    let nx = idiv(sy * ONE, len);
    let ny = idiv(-sx * ONE, len);
    if (nx === 0 || ny === 0) continue; // so close to axis-aligned that bounds suffice
    if (nx < 0) {
      nx = -nx;
      ny = -ny;
    }
    let dup = false;
    for (let j = 0; j < axes.length; j += 2) {
      if (axes[j] === nx && axes[j + 1] === ny) dup = true;
    }
    if (dup) continue;
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < n; k++) {
      const d = verts[k * 2]! * nx + verts[k * 2 + 1]! * ny;
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    axes.push(nx, ny);
    proj.push(lo, hi);
  }

  return { verts: [...verts], minX, minY, maxX, maxY, axes, proj, isBox: axes.length === 0 && n === 4 };
}

/**
 * Strict overlap between the shape translated by (ox, oy) and the box
 * [x0, x1) x [y0, y1). Touching edges do not overlap.
 */
export function shapeOverlapsBox(
  s: ConvexShape, ox: number, oy: number,
  x0: number, y0: number, x1: number, y1: number,
): boolean {
  x0 -= ox; x1 -= ox; y0 -= oy; y1 -= oy;
  if (x1 <= s.minX || x0 >= s.maxX || y1 <= s.minY || y0 >= s.maxY) return false;
  const axes = s.axes, proj = s.proj;
  for (let i = 0; i < axes.length; i += 2) {
    const nx = axes[i]!, ny = axes[i + 1]!;
    const bMin = x0 * nx + (ny >= 0 ? y0 : y1) * ny;
    const bMax = x1 * nx + (ny >= 0 ? y1 : y0) * ny;
    if (bMax <= proj[i]! || bMin >= proj[i + 1]!) return false;
  }
  return true;
}

/**
 * Minimum-translation contact for an overlapping shape and box. The y axis is
 * tested first and wins ties, so a box standing on a ledge corner is "on top"
 * rather than "beside".
 */
export function shapeContactBox(
  s: ConvexShape, ox: number, oy: number,
  x0: number, y0: number, x1: number, y1: number,
  out: Contact,
): void {
  x0 -= ox; x1 -= ox; y0 -= oy; y1 -= oy;
  const up = (y1 - s.minY) * ONE;
  const down = (s.maxY - y0) * ONE;
  if (up <= down) set(out, 0, -ONE, up);
  else set(out, 0, ONE, down);
  const left = (x1 - s.minX) * ONE;
  const right = (s.maxX - x0) * ONE;
  if (left < out.depth && left <= right) set(out, -ONE, 0, left);
  else if (right < out.depth) set(out, ONE, 0, right);
  const axes = s.axes, proj = s.proj;
  for (let i = 0; i < axes.length; i += 2) {
    const nx = axes[i]!, ny = axes[i + 1]!;
    const bMin = x0 * nx + (ny >= 0 ? y0 : y1) * ny;
    const bMax = x1 * nx + (ny >= 0 ? y1 : y0) * ny;
    const neg = bMax - proj[i]!;
    const pos = proj[i + 1]! - bMin;
    if (neg < out.depth && neg <= pos) set(out, -nx, -ny, neg);
    else if (pos < out.depth) set(out, nx, ny, pos);
  }
}

/**
 * The face a box runs into when nudged by (dx, dy) (each -1, 0 or 1) from a
 * position where it does not overlap the shape (swept SAT): among the axes
 * that separate it beforehand, the one that closes last. Ties go to the
 * most directly opposing face, so a box landing exactly on a slope's corner
 * vertex counts as standing on top. Returns false if nothing separates the
 * box at its current position or the nudge closes no gap.
 * Sets out.depth to 0.
 */
export function shapeSweptContact(
  s: ConvexShape, ox: number, oy: number,
  x0: number, y0: number, x1: number, y1: number,
  dx: number, dy: number, out: Contact,
): boolean {
  x0 -= ox; x1 -= ox; y0 -= oy; y1 -= oy;
  let found = false, bestSep = 0, bestRate = 1;
  const consider = (nx: number, ny: number, sep: number): void => {
    const rate = -(nx * dx + ny * dy);
    // Gaps the nudge can't close are irrelevant; this also bounds sep * rate below 2^53.
    if (rate <= 0 || sep < 0 || sep >= rate) return;
    const a = sep * bestRate, b = bestSep * rate;
    if (!found || a > b || (a === b && rate > bestRate)) {
      found = true;
      bestSep = sep;
      bestRate = rate;
      set(out, nx, ny, 0);
    }
  };
  consider(0, -ONE, (s.minY - y1) * ONE);
  consider(0, ONE, (y0 - s.maxY) * ONE);
  consider(-ONE, 0, (s.minX - x1) * ONE);
  consider(ONE, 0, (x0 - s.maxX) * ONE);
  const axes = s.axes, proj = s.proj;
  for (let i = 0; i < axes.length; i += 2) {
    const nx = axes[i]!, ny = axes[i + 1]!;
    const bMin = x0 * nx + (ny >= 0 ? y0 : y1) * ny;
    const bMax = x1 * nx + (ny >= 0 ? y1 : y0) * ny;
    consider(-nx, -ny, proj[i]! - bMax);
    consider(nx, ny, bMin - proj[i + 1]!);
  }
  return found;
}

function set(c: Contact, nx: number, ny: number, depth: number): void {
  c.nx = nx;
  c.ny = ny;
  c.depth = depth;
}
