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

/** Kept free between a pointer and the edges of the view: there is a clock at the top and abilities at the bottom. */
const INSET = { side: 70, top: 150, bottom: 110 };

/**
 * Where in a view (px from its top left) to draw a pointer to something at
 * (dx, dy) from its middle, and at which angle. Null when that is in view.
 */
export function edgePoint(dx: number, dy: number, width: number, height: number): { x: number; y: number; angle: number } | null {
  const right = Math.max(1, width / 2 - INSET.side), up = Math.max(1, height / 2 - INSET.top), down = Math.max(1, height / 2 - INSET.bottom);
  const beyond = Math.max(Math.abs(dx) / right, dy < 0 ? -dy / up : dy / down);
  if (beyond <= 1) return null;
  return { x: width / 2 + dx / beyond, y: height / 2 + dy / beyond, angle: Math.atan2(dy, dx) };
}
