import type { MapDef } from '@wiz/sim';

/** Debug annotation drawn in the world. Pixels, not sim units. */
export interface MapLabel {
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

/** What a lamp's light is like. The theme decides on the exact colours. */
export type LampColor = 'accent' | 'ember' | 'ice' | 'moon';

/** A lamp: decoration that lights the level, never solid. Pixels, not sim units. */
export type MapLamp = (
  /** Standing on the ground at (x, y). */
  | { readonly kind: 'post'; readonly x: number; readonly y: number }
  /** Hanging `length` px below (x, y), the underside of something. */
  | { readonly kind: 'hanging'; readonly x: number; readonly y: number; readonly length: number }
) & {
  /** Default: the theme's accent colour. */
  readonly color?: LampColor;
};

/** Ground to the middle of the light. */
export const LAMP_POST_HEIGHT = 74;

/** Where a lamp's light comes from. */
export const lampBulb = (l: MapLamp): { x: number; y: number } => ({ x: l.x, y: l.kind === 'post' ? l.y - LAMP_POST_HEIGHT : l.y + l.length });

/** The visual styles a level can have. The client says what each one looks like. */
export type ThemeId = 'emerald';

/** A level: its geometry plus what it takes to present it. A new level is a new entry in MAPS. */
export interface MapEntry {
  /** Stable id: what the server and replays refer to. */
  readonly id: string;
  readonly name: string;
  /** Presentation-only. Never read by the sim. */
  readonly theme: ThemeId;
  /** Simulation data. Must be identical on every peer. */
  readonly def: MapDef;
  /** What the areas in def.shrines are called, in the same order. */
  readonly shrineNames?: readonly string[];
  /** Presentation-only annotations. Never read by the sim. */
  readonly labels: readonly MapLabel[];
  /** Presentation-only. Never read by the sim. */
  readonly lamps: readonly MapLamp[];
}
