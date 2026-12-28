/** Progress (0 to 1) from which a side is close to claiming a shrine. */
const CLOSE = 0.5;

/** The side that is close to claiming a shrine, so that it turns their colour, or -1. */
export const shrineCloseTo = (side: number, progress: number): number => (side >= 0 && progress >= CLOSE ? side : -1);
