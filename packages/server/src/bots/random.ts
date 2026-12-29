/** Integers in [0, n). */
export type RandomInts = (n: number) => number;

/** Always the same ones for a seed. mulberry32. */
export function randomInts(seed: number): RandomInts {
  return (n) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

/** Integer from -n to n. */
export const either = (rand: RandomInts, n: number): number => rand(2 * n + 1) - n;
