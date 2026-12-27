import { px, rect, type AreaDef, type PathDef, type SolidDef, type SpawnDef } from '@wiz/sim';

/* Helpers for writing levels in pixels. */

export const r = (x: number, y: number, w: number, h: number, opts: { oneWay?: boolean; path?: PathDef } = {}): SolidDef =>
  rect(px(x), px(y), px(w), px(h), opts);

/** A platform you can jump up through and drop down from. */
export const ledge = (x: number, y: number, w: number, move?: PathDef): SolidDef => r(x, y, w, 10, { oneWay: true, ...(move ? { path: move } : {}) });

/** Convex, as x, y, x, y... */
export const poly = (...pts: number[]): SolidDef => ({ verts: pts.map(px) });

export const path = (points: [number, number][], segmentTicks: number[], phase = 0): PathDef => ({
  points: points.map(([x, y]) => [px(x), px(y)] as const),
  segmentTicks,
  phase,
});

export const area = (x: number, y: number, w: number, h: number): AreaDef => ({ x: px(x), y: px(y), w: px(w), h: px(h) });

const PLAYER_H = 36;
/** Standing on something whose top is at `top`. */
export const spawn = (x: number, top: number): SpawnDef => ({ x: px(x), y: px(top - PLAYER_H) });
