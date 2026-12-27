import { level1 } from './level1.js';
import { sanctum } from './sanctum.js';
import { triad } from './triad.js';
import type { MapEntry } from './types.js';

export { LAMP_POST_HEIGHT, lampBulb } from './types.js';
export type { LampColor, MapEntry, MapLabel, MapLamp, ThemeId } from './types.js';
export { level1, sanctum, triad };

/** Every level, in the order to offer them. */
export const MAPS: readonly MapEntry[] = [sanctum, triad, level1];

/** Played when nothing else is chosen. */
export const DEFAULT_MAP_ID = sanctum.id;

/** Where matches of the main mode are played. */
export const DEFAULT_MATCH_MAP_ID = triad.id;

export function getMap(id: string): MapEntry {
  const m = MAPS.find((x) => x.id === id);
  if (!m) throw new Error(`unknown map "${id}"`);
  return m;
}
