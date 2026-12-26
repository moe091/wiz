import { SpellId } from '@wiz/sim';

/** How a spell is drawn. Pure data: the renderers never ask which spell it is. */
export interface SpellLook {
  /** Hot centre and surrounding colour, of the projectile and its explosion. */
  readonly core: number;
  readonly glow: number;
  /** Light it casts on a dark level: colour, diameter in world px, strength. */
  readonly light: { readonly color: number; readonly size: number; readonly alpha: number };
}

const LOOKS: Readonly<Record<SpellId, SpellLook>> = {
  [SpellId.Fireball]: { core: 0xffd166, glow: 0xef6c35, light: { color: 0xff8a3c, size: 460, alpha: 0.42 } },
};

/** The look of a spell by id, as found in projectiles and events. */
export const spellLook = (id: number): SpellLook => (LOOKS as Readonly<Record<number, SpellLook>>)[id] ?? LOOKS[SpellId.Fireball];
