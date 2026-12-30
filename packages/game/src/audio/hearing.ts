/** How loud (0 to 1) and from which side (-1 left, 1 right) something is heard. */
export interface Heard {
  readonly gain: number;
  readonly pan: number;
}

/** Heard fully up to `near`, not at all from `far` (world px). The view is about 800 to either side. */
const NEAR = 300, FAR = 1500;
/** So far to the side is all the way there; even then the other ear gets a little. */
const SIDE = 900, MAX_PAN = 0.8;

/** Not anywhere in the level: about the listener, or the match. */
export const EVERYWHERE: Heard = { gain: 1, pan: 0 };

/** Something `dx`, `dy` px from the middle of the view. */
export function hear(dx: number, dy: number): Heard {
  const closeness = 1 - (Math.hypot(dx, dy) - NEAR) / (FAR - NEAR);
  return { gain: Math.max(0, Math.min(1, closeness)) ** 2, pan: Math.max(-1, Math.min(1, dx / SIDE)) * MAX_PAN };
}
