import { SpellId, type SpellDef } from '@wiz/sim';

/** How a spell is drawn. Pure data: the renderers never ask which spell it is. */
export interface SpellLook {
  /** 'slam': the caster themself, no projectiles (players/Slams.ts). */
  readonly shape: 'ball' | 'spike' | 'slam';
  /** Its icon in the ability bar (ui/icons.ts). */
  readonly icon: 'fireball' | 'icicles' | 'slam';
  /** Hot centre and surrounding colour, of the projectile and its explosion. */
  readonly core: number;
  readonly glow: number;
  /** Radius of a ball, half the width of a spike, in world px. A little smaller than its hitbox (SpellDef.size), so that near misses hit. */
  readonly radius: number;
  /** What its embers and flames go through as they burn out, hottest first. */
  readonly fire: readonly number[];
  /** Light it casts on a dark level: colour, diameter in world px, strength. */
  readonly light: { readonly color: number; readonly size: number; readonly alpha: number };
}

const LOOKS: Readonly<Record<SpellId, SpellLook>> = {
  [SpellId.Fireball]: {
    shape: 'ball', icon: 'fireball',
    core: 0xffd166, glow: 0xff6a1f, radius: 10.4,
    fire: [0xfff2c2, 0xffc040, 0xff7a1a, 0xe0361a, 0x6e1420],
    light: { color: 0xff8a3c, size: 380, alpha: 0.6 },
  },
  [SpellId.Icicles]: {
    shape: 'spike', icon: 'icicles',
    core: 0xd9f6ff, glow: 0x3fa4ff, radius: 10.8,
    fire: [0xffffff, 0xc4efff, 0x74cbff, 0x3a86ff, 0x1c2f8a],
    light: { color: 0x5ab4ff, size: 150, alpha: 0.2 }, // ten at once add up,
  },
  [SpellId.Slam]: {
    shape: 'slam', icon: 'slam',
    core: 0xffffff, glow: 0xd3dcf5, radius: 16,
    fire: [0xffffff, 0xe8eeff, 0xb9c4e0, 0x7d88a6, 0x3a4258],
    light: { color: 0xe4ebff, size: 200, alpha: 0.35 },
  },
};

/** How big and how bright a projectile is drawn, compared to the look of its spell. */
export interface CastLook {
  readonly scale: number;
  readonly glow: number;
}

/**
 * Upgrades can change how big projectiles are and how many there are at once.
 * Those of a fan share the light of one, or together they would outshine
 * everything around them.
 * @param base the spell without upgrades
 */
export function castLook(def: SpellDef | undefined, base: SpellDef | undefined): CastLook {
  if (!def || !base) return { scale: 1, glow: 1 };
  const fan = def.count > 1;
  return { scale: (def.size / base.size) * (fan ? 0.88 : 1), glow: fan ? 1 / Math.pow(def.count, 0.75) : 1 };
}

/** The look of a spell by id, as found in projectiles and events. */
export const spellLook = (id: number): SpellLook => (LOOKS as Readonly<Record<number, SpellLook>>)[id] ?? LOOKS[SpellId.Fireball];
