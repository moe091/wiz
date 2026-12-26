import type { ThemeId } from '@wiz/maps';
import { emerald } from './emerald.js';
import type { LevelTheme } from './LevelTheme.js';

export type { LevelArt, LevelTheme } from './LevelTheme.js';

/** What each theme a map can name looks like. */
export const THEMES: Readonly<Record<ThemeId, LevelTheme>> = { emerald };
