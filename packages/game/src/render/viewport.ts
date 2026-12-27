/** How much of the level fits on a screen, in world px: 1600 x 900 on a 16:9 one. */
const VIEW_AREA = 1600 * 900;
/** Width by height. Anything squarer or longer gets black bars instead of an ever longer view one way. */
const SQUAREST = 5 / 4, LONGEST = 2.4;

export interface Viewport {
  /** The part of the window used, in window px. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Window px per world px. */
  readonly scale: number;
}

/**
 * Where to draw the game in a window, so that everybody sees equally much of
 * the level whatever the size of their screen: the same area, in the shape of
 * their window.
 */
export function viewport(width: number, height: number): Viewport {
  const w = Math.max(1, Math.min(width, Math.round(height * LONGEST))), h = Math.max(1, Math.min(height, Math.round(width / SQUAREST)));
  return { x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2), w, h, scale: Math.sqrt((w * h) / VIEW_AREA) };
}
