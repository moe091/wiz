import { playground } from './playground.js';
import type { MapEntry } from './types.js';

export { LAMP_POST_HEIGHT, lampBulb } from './types.js';
export type { MapEntry, MapLabel, MapLamp } from './types.js';
export { playground };

export const MAPS: readonly MapEntry[] = [playground];

export function getMap(id: string): MapEntry {
  const m = MAPS.find((x) => x.id === id);
  if (!m) throw new Error(`unknown map "${id}"`);
  return m;
}
