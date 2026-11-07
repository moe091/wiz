/**
 * Seeded PRNG (mulberry32). Its whole state is one int32 that lives in
 * SimState, so snapshots and rollbacks reproduce random rolls exactly.
 */
export interface RngState {
  rng: number;
}

/** Next uint32. */
export function nextU32(s: RngState): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Integer in [0, n). n must be in [1, 2^31]. */
export function nextInt(s: RngState, n: number): number {
  return nextU32(s) % n;
}
