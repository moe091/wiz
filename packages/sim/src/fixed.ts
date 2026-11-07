/**
 * Integer math for the simulation.
 *
 * Every value in sim state is an integer that fits in int32. Intermediate
 * products stay below 2^53 so plain JS numbers are exact; IEEE-754 `+ - *`
 * on exact integers is bit-identical on every engine. Division and square
 * roots go through the helpers below, which are exact by construction.
 *
 * This is the only sim module allowed to use `/` and float Math (see
 * eslint.config.js): the conversion helpers are for authoring maps and
 * config, never for per-tick logic.
 */

/** World units per pixel. Positions are integers in these units. */
export const SUBPX = 256;
/** Q16 fixed-point scale used for unit vectors (normals). */
export const ONE = 65536;
/** Simulation ticks per second. */
export const TICK_RATE = 60;
/** Max absolute world coordinate (in units) so products stay exact. 2^24 units = 65536 px. */
export const MAX_COORD = 16777216;

/** Pixels -> world units. */
export function px(n: number): number {
  return Math.round(n * SUBPX);
}

/** Pixels per second -> units per tick. */
export function pxPerSec(n: number): number {
  return Math.round((n * SUBPX) / TICK_RATE);
}

/** Pixels per second squared -> units per tick squared. */
export function pxPerSec2(n: number): number {
  return Math.round((n * SUBPX) / (TICK_RATE * TICK_RATE));
}

/** Seconds -> ticks. */
export function seconds(n: number): number {
  return Math.round(n * TICK_RATE);
}

/**
 * Integer division truncating toward zero, exact for safe integers.
 * a / b is correctly rounded by IEEE-754, which can land one off the true
 * quotient near integer boundaries; the remainder check fixes that.
 */
export function idiv(a: number, b: number): number {
  if (b === 0) throw new RangeError('idiv by zero');
  let q = Math.trunc(a / b);
  const r = a - q * b;
  const s = (a < 0) !== (b < 0) ? -1 : 1;
  if (r !== 0 && (r < 0) !== (a < 0)) q -= s;
  else if (Math.abs(r) >= Math.abs(b)) q += s;
  return q;
}

/** floor(sqrt(n)) for a non-negative safe integer, exact. */
export function isqrt(n: number): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`isqrt of ${n}`);
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Moves v toward target by at most delta (delta >= 0). */
export function approach(v: number, target: number, delta: number): number {
  if (v < target) return Math.min(v + delta, target);
  if (v > target) return Math.max(v - delta, target);
  return v;
}

export function sign(v: number): number {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

export function assertInt(name: string, v: number): void {
  if (!Number.isSafeInteger(v)) throw new TypeError(`${name} must be an integer, got ${v}`);
}
