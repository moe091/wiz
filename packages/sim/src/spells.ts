import { assertInt, px, pxPerSec, pxPerSec2, seconds } from './fixed.js';
import { Button } from './input.js';

/*
 * What spells exist and which button casts which slot. Buttons trigger
 * slots, never spells: each player carries the spell equipped in each slot
 * (PlayerState.spell0...), and casting.ts casts whatever is there.
 */

/** How a spell behaves when cast. A new kind needs an entry in casting.ts (compile error otherwise). */
export const SpellKind = { Projectile: 0 } as const;
export type SpellKind = (typeof SpellKind)[keyof typeof SpellKind];

export const isSpellKind = (n: number): n is SpellKind => (Object.values(SpellKind) as number[]).includes(n);

/** What a projectile does when it touches terrain. */
export const TerrainHit = { Vanish: 0, Explode: 1 } as const;

/**
 * A castable spell. Flat and integer-only so it serializes into the config
 * the server sends (and hashes). New spells are mostly new data; behaviour
 * that data can't express gets a new SpellKind.
 */
export interface SpellDef {
  /** SpellKind value: which behaviour casts it (see casting.ts). */
  readonly kind: number;
  readonly manaCost: number;
  readonly cooldownTicks: number;
  /** Startup: ticks between pressing cast and the projectile appearing. */
  readonly castTicks: number;
  /** Units/tick at launch. */
  readonly speed: number;
  /**
   * Percentage of the caster's speed along the aim direction added to `speed`
   * (moving away from the aim subtracts). Only the speed changes: a shot
   * always leaves exactly where it was aimed. 0: always `speed`.
   */
  readonly inheritVelocityPct: number;
  /** Slowest possible launch, as a percentage of `speed`. At least 1, so a shot can't stall or fly backwards. */
  readonly minSpeedPct: number;
  /** Fastest possible launch, as a percentage of `speed`. */
  readonly maxSpeedPct: number;
  /** Units/tick per tick, downward. */
  readonly gravity: number;
  /** Side of the square that hits players, in units. */
  readonly size: number;
  /** Side of the square that hits terrain. Narrower than a player, or shots would hit the wall their caster is touching. */
  readonly terrainSize: number;
  readonly lifetimeTicks: number;
  readonly directDamage: number;
  /** Velocity (units/tick) added to a directly hit player, along the projectile's travel. */
  readonly directKnockback: number;
  /** TerrainHit value. */
  readonly onTerrain: number;
  /** Splash reaches this far (units) from the impact, falling off linearly to 0. */
  readonly splashRadius: number;
  /** Splash damage right at the impact. The caster never takes splash damage. */
  readonly splashDamage: number;
  /** Knockback (units/tick) right at the impact, away from it. Applies to the caster too. */
  readonly splashKnockback: number;
}

export const SPELL_KEYS = [
  'kind', 'manaCost', 'cooldownTicks', 'castTicks', 'speed', 'gravity', 'size', 'lifetimeTicks',
  'directDamage', 'directKnockback', 'onTerrain', 'splashRadius', 'splashDamage', 'splashKnockback',
  'inheritVelocityPct', 'minSpeedPct', 'maxSpeedPct', 'terrainSize',
] as const satisfies readonly (keyof SpellDef)[];

type MissingSpellKey = Exclude<keyof SpellDef, (typeof SPELL_KEYS)[number]>;
const _allSpellKeys: MissingSpellKey extends never ? true : MissingSpellKey = true;
void _allSpellKeys;

export const FIREBALL: SpellDef = {
  kind: SpellKind.Projectile,
  manaCost: 1500,
  cooldownTicks: seconds(0.4),
  castTicks: 0,
  speed: pxPerSec(750),
  inheritVelocityPct: 90,
  minSpeedPct: 80,
  maxSpeedPct: 180,
  gravity: pxPerSec2(240),
  size: px(24), // a little bigger than it looks (render/spellLooks.ts), so near misses hit
  terrainSize: px(16),
  lifetimeTicks: seconds(3),
  directDamage: 25,
  directKnockback: pxPerSec(207),
  onTerrain: TerrainHit.Explode,
  splashRadius: px(144),
  splashDamage: 15,
  splashKnockback: pxPerSec(578),
};

/**
 * Every spell in the game. A spell's id is its index in SPELLS and in
 * SimConfig.spells: it goes over the wire, so append only.
 */
export const SpellId = { Fireball: 0 } as const;
export type SpellId = (typeof SpellId)[keyof typeof SpellId];

const BY_ID: Readonly<Record<SpellId, SpellDef>> = {
  [SpellId.Fireball]: FIREBALL,
};
export const SPELLS: readonly SpellDef[] = Object.values(BY_ID); // integer keys come out in ascending order

/** Nothing equipped in a slot. */
export const NO_SPELL = -1;

/**
 * A player's spell slots: the button that casts each one and the PlayerState
 * fields holding its spell and cooldown. Another slot is another row here,
 * plus its button and state fields.
 */
export const SPELL_SLOTS = [
  { button: Button.Cast1, spell: 'spell0', cooldown: 'cooldown0' },
  { button: Button.Cast2, spell: 'spell1', cooldown: 'cooldown1' },
] as const;

/** Spell ids by slot. Missing slots are empty. */
export type Loadout = readonly number[];

/** One entry per slot, checked against the number of spells there are. */
export function normalizeLoadout(loadout: Loadout, spellCount: number): Loadout {
  if (loadout.length > SPELL_SLOTS.length) throw new RangeError(`at most ${SPELL_SLOTS.length} spells can be equipped`);
  return SPELL_SLOTS.map((_, slot) => {
    const id = loadout[slot] ?? NO_SPELL;
    assertInt(`loadout[${slot}]`, id);
    if (id !== NO_SPELL && (id < 0 || id >= spellCount)) throw new RangeError(`loadout[${slot}]: no spell ${id}`);
    return id;
  });
}
