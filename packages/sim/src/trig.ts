import { AIM_MASK, AIM_STEPS } from './input.js';
import { SIN_QUARTER } from './trig-table.js';

const QUARTER = AIM_STEPS >> 2;

/** sin of an angle in AIM_STEPS units, Q16 (-ONE..ONE). Exact table lookup: identical on every engine. */
export function sinA(angle: number): number {
  const a = angle & AIM_MASK;
  if (a <= QUARTER) return SIN_QUARTER[a]!;
  if (a <= QUARTER * 2) return SIN_QUARTER[QUARTER * 2 - a]!;
  if (a <= QUARTER * 3) return -SIN_QUARTER[a - QUARTER * 2]!;
  return -SIN_QUARTER[AIM_STEPS - a]!;
}

/** cos of an angle in AIM_STEPS units, Q16. */
export function cosA(angle: number): number {
  return sinA(angle + QUARTER);
}
