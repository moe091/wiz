import type { LevelLook } from '../scenery/look.js';
import type { LevelContext, Scenery } from '../scenery/Scenery.js';
import type { Terrain } from '../Terrain.js';

/** Everything drawn for a level apart from players and spells. */
export interface LevelArt {
  readonly terrain: Terrain;
  readonly scenery: readonly Scenery[];
  setLook(look: LevelLook): void;
}

/**
 * A visual style for levels: which terrain and scenery to use, and with what
 * colours. Works for any map, since everything is generated from its shapes.
 */
export interface LevelTheme {
  /** Colour behind everything (CSS). */
  readonly background: string;
  readonly look: LevelLook;
  /** Creates the art, showing `look`. */
  build(ctx: LevelContext): LevelArt;
}
