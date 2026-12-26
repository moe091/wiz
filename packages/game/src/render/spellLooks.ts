import { SpellId } from '@wiz/sim';

/** How a spell is drawn. Pure data: the renderers never ask which spell it is. */
export interface SpellLook {
  /** Hot centre and surrounding colour, of the projectile and its explosion. */
  readonly core: number;
  readonly glow: number;
  /** Radius of the ball in world px. A little smaller than its hitbox (SpellDef.size), so that near misses hit. */
  readonly radius: number;
  /** What its embers and flames go through as they burn out, hottest first. */
  readonly fire: readonly number[];
  /** Light it casts on a dark level: colour, diameter in world px, strength. */
  readonly light: { readonly color: number; readonly size: number; readonly alpha: number };
}

const LOOKS: Readonly<Record<SpellId, SpellLook>> = {
  [SpellId.Fireball]: {
    core: 0xffd166, glow: 0xff6a1f, radius: 10.4,
    fire: [0xfff2c2, 0xffc040, 0xff7a1a, 0xe0361a, 0x6e1420],
    light: { color: 0xff8a3c, size: 380, alpha: 0.6 },
  },
};

/** The look of a spell by id, as found in projectiles and events. */
export const spellLook = (id: number): SpellLook => (LOOKS as Readonly<Record<number, SpellLook>>)[id] ?? LOOKS[SpellId.Fireball];
