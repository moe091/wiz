import { MAX_COORD, assertInt, idiv } from './fixed.js';
import { boxShape, convexShape, type ConvexShape } from './geometry.js';

/**
 * Kinematic path: the solid's offset is a pure function of the tick, so
 * every peer computes moving platforms locally with no network traffic.
 */
export interface PathDef {
  /** Offsets in world units relative to the authored shape. The path loops back to the first point. */
  readonly points: readonly (readonly [number, number])[];
  /** Ticks spent on each segment points[i] -> points[(i + 1) % n]. */
  readonly segmentTicks: readonly number[];
  /** Tick offset into the loop. */
  readonly phase?: number;
}

export interface SolidDef {
  /** Convex polygon vertices in world units. */
  readonly verts: readonly number[];
  /** Only blocks things falling onto its top. Must be an axis-aligned box. */
  readonly oneWay?: boolean;
  readonly path?: PathDef;
}

export interface SpawnDef {
  /** Top-left of the player box, in world units. */
  readonly x: number;
  readonly y: number;
}

/** A box in world units. */
export interface AreaDef {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface MapDef {
  readonly solids: readonly SolidDef[];
  /** Where players come back after dying, and where those without a side start. */
  readonly spawns: readonly SpawnDef[];
  /** Where each side starts a round together: one group of places per side. */
  readonly starts?: readonly (readonly SpawnDef[])[];
  /** The areas sides fight over, for the main mode. */
  readonly shrines?: readonly AreaDef[];
}

export interface CompiledPath {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly ticks: readonly number[];
  readonly total: number;
  readonly phase: number;
}

export interface Solid {
  readonly index: number;
  readonly shape: ConvexShape;
  readonly oneWay: boolean;
  readonly path: CompiledPath | null;
}

/**
 * Immutable map geometry. Static solids come first (indices
 * [0, staticCount)), kinematic ones after. Nothing here is part of the
 * snapshot; peers must load the same map.
 */
export interface CompiledMap {
  readonly solids: readonly Solid[];
  readonly staticCount: number;
  readonly spawns: readonly SpawnDef[];
  readonly starts: readonly (readonly SpawnDef[])[];
  readonly shrines: readonly AreaDef[];
}

/** Authoring helper: axis-aligned rectangle in world units. */
export function rect(
  x: number, y: number, w: number, h: number,
  opts: { oneWay?: boolean; path?: PathDef } = {},
): SolidDef {
  return { verts: boxShape(x, y, w, h).verts, ...opts };
}

export function compileMap(def: MapDef): CompiledMap {
  if (def.spawns.length === 0) throw new RangeError('map needs at least one spawn');
  const { spawns, starts = [], shrines = [] } = def;
  if (starts.some((g) => g.length === 0)) throw new RangeError('a side needs at least one place to start');
  for (const s of [...spawns, ...starts.flat()]) {
    assertInt('spawn.x', s.x);
    assertInt('spawn.y', s.y);
  }
  for (const a of shrines) {
    for (const k of ['x', 'y', 'w', 'h'] as const) assertInt(`shrine.${k}`, a[k]);
    if (a.w <= 0 || a.h <= 0) throw new RangeError('a shrine area must have a size');
  }
  const ordered = [...def.solids.filter((s) => !s.path), ...def.solids.filter((s) => s.path)];
  const solids = ordered.map((d, index): Solid => {
    const shape = convexShape(d.verts);
    const oneWay = d.oneWay ?? false;
    if (oneWay && !shape.isBox) throw new RangeError(`one-way solid ${index} must be an axis-aligned box`);
    return { index, shape, oneWay, path: d.path ? compilePath(d.path) : null };
  });
  return { solids, staticCount: def.solids.filter((s) => !s.path).length, spawns, starts, shrines };
}

function compilePath(p: PathDef): CompiledPath {
  if (p.points.length < 2) throw new RangeError('path needs at least 2 points');
  if (p.segmentTicks.length !== p.points.length) throw new RangeError('one segmentTicks entry per point');
  let total = 0;
  for (const t of p.segmentTicks) {
    assertInt('segmentTicks', t);
    if (t <= 0) throw new RangeError('segmentTicks must be positive');
    total += t;
  }
  for (const [x, y] of p.points) {
    assertInt('path x', x);
    assertInt('path y', y);
    if (Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD) throw new RangeError('path point out of range');
  }
  const phase = p.phase ?? 0;
  assertInt('phase', phase);
  return { xs: p.points.map((q) => q[0]), ys: p.points.map((q) => q[1]), ticks: [...p.segmentTicks], total, phase };
}

/** Offset of a kinematic path at the given tick. */
export function pathOffset(p: CompiledPath, tick: number, out: { x: number; y: number }): void {
  let t = (tick + p.phase) % p.total;
  if (t < 0) t += p.total;
  const n = p.xs.length;
  for (let i = 0; i < n; i++) {
    const seg = p.ticks[i]!;
    if (t < seg) {
      const j = (i + 1) % n;
      const ax = p.xs[i]!, ay = p.ys[i]!;
      out.x = ax + idiv((p.xs[j]! - ax) * t, seg);
      out.y = ay + idiv((p.ys[j]! - ay) * t, seg);
      return;
    }
    t -= seg;
  }
  throw new Error('unreachable: path time out of range');
}
