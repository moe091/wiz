import { assertInt, px, pxPerSec, pxPerSec2, seconds } from './fixed.js';
import { Button } from './input.js';

/*
 * What spells exist and which button casts which slot. Buttons trigger
 * slots, never spells: each player carries the spell equipped in each slot
 * (PlayerState.spell0...), and casting.ts casts whatever is there.
 */

/** How a spell behaves when cast. A new kind needs an entry in casting.ts (compile error otherwise). */
export const SpellKind = {
  /** Launched along the aim: one projectile, or `count` of them fanned out. */
  Projectile: 0,
  /** Hold to draw a path with the pointer; projectiles then appear along it, one after the other (strokes.ts). */
  Drawn: 1,
  /** The caster shoots straight down until they land (motions/slam.ts). Only in the air. */
  Slam: 2,
} as const;
export type SpellKind = (typeof SpellKind)[keyof typeof SpellKind];

export const isSpellKind = (n: number): n is SpellKind => (Object.values(SpellKind) as number[]).includes(n);

/** Most projectiles that one cast can release. */
export const MAX_SHOTS = 32;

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
  /** Projectiles launched at once, and the angle between neighbours (AIM_STEPS to a full turn). For drawn spells, see drawCount. */
  readonly count: number;
  readonly fanAngle: number;
  /** Units/tick at launch, or of the caster in a slam. */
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
  /** Side of the square that hits players, in units. In a slam, how wide the caster hits. */
  readonly size: number;
  /** How far that square is drawn out upwards, in units, for something long that falls. Never past where it appeared. In a slam, how far above the caster it hits. */
  readonly tail: number;
  /** Side of the square that hits terrain. Narrower than a player, or shots would hit the wall their caster is touching. */
  readonly terrainSize: number;
  /** Also the longest a slam can last. */
  readonly lifetimeTicks: number;
  readonly directDamage: number;
  /** Velocity (units/tick) added to a directly hit player, along the projectile's travel, or away from someone slamming. */
  readonly directKnockback: number;
  /** A directly hit player is frozen for this long: freezePct percent slower. Another hit starts the time again. */
  readonly freezeTicks: number;
  readonly freezePct: number;
  /** Direct hits deal this much more damage (%) to a frozen player, and end the freeze. 0: they leave it alone. */
  readonly shatterPct: number;
  /** TerrainHit value. */
  readonly onTerrain: number;
  /** Splash reaches this far (units) from the impact, falling off linearly to 0. */
  readonly splashRadius: number;
  /** 0: the splash is round. Otherwise it is a wave: this far above and below the impact it is as strong as at its height, and only the distance to the side counts. */
  readonly splashHeight: number;
  /** Splash damage right at the impact. The caster never takes splash damage. */
  readonly splashDamage: number;
  /** Knockback (units/tick) right at the impact, away from it. Applies to the caster too, except when it is they who land. */
  readonly splashKnockback: number;
  /**
   * A projectile that appears inside terrain has this many ticks to fall out
   * of it. Players it hits from the start, and terrain as soon as it is free.
   */
  readonly terrainGraceTicks: number;
  /** Slams only: the caster is immune on the way down and for this long after landing. 0: never. */
  readonly immuneTicks: number;

  // Drawn spells only, 0 for the rest. castTicks is the wait between letting go and the first projectile.

  /** Shortest hold that casts. Letting go earlier calls it off. */
  readonly drawMinTicks: number;
  /** The path stops growing after this, and waits for the button to be let go. */
  readonly drawMaxTicks: number;
  /** Furthest from the caster the path can go, in units. */
  readonly drawRange: number;
  /** How far apart the two ends of the path have to be, in units. Anything less isn't cast, and costs nothing. */
  readonly drawMinSpan: number;
  /** Projectiles, evenly spaced along the path from its first point to its last. */
  readonly drawCount: number;
  /** Ticks over which they appear: one every drawSpreadTicks / drawCount. 0: all at once. */
  readonly drawSpreadTicks: number;
}

export const SPELL_KEYS = [
  'kind', 'manaCost', 'cooldownTicks', 'castTicks', 'speed', 'gravity', 'size', 'lifetimeTicks',
  'directDamage', 'directKnockback', 'onTerrain', 'splashRadius', 'splashDamage', 'splashKnockback',
  'inheritVelocityPct', 'minSpeedPct', 'maxSpeedPct', 'terrainSize',
  'terrainGraceTicks', 'drawMinTicks', 'drawMaxTicks', 'drawRange', 'drawMinSpan', 'drawCount', 'drawSpreadTicks',
  'tail', 'freezeTicks', 'freezePct', 'count', 'fanAngle', 'shatterPct', 'splashHeight', 'immuneTicks',
] as const satisfies readonly (keyof SpellDef)[];

type MissingSpellKey = Exclude<keyof SpellDef, (typeof SPELL_KEYS)[number]>;
const _allSpellKeys: MissingSpellKey extends never ? true : MissingSpellKey = true;
void _allSpellKeys;

export const FIREBALL: SpellDef = {
  kind: SpellKind.Projectile,
  manaCost: 1500,
  cooldownTicks: seconds(0.4),
  castTicks: 0,
  count: 1,
  fanAngle: 0,
  speed: pxPerSec(574),
  inheritVelocityPct: 90,
  minSpeedPct: 80,
  maxSpeedPct: 180,
  gravity: pxPerSec2(140),
  size: px(24), // a little bigger than it looks (render/spellLooks.ts), so near misses hit
  tail: 0,
  terrainSize: px(16),
  lifetimeTicks: seconds(3.5),
  directDamage: 25,
  directKnockback: pxPerSec(158),
  freezeTicks: 0,
  freezePct: 0,
  shatterPct: 0,
  onTerrain: TerrainHit.Explode,
  splashRadius: px(144),
  splashHeight: 0,
  splashDamage: 15,
  splashKnockback: pxPerSec(442),
  terrainGraceTicks: 0,
  immuneTicks: 0,
  drawMinTicks: 0,
  drawMaxTicks: 0,
  drawRange: 0,
  drawMinSpan: 0,
  drawCount: 0,
  drawSpreadTicks: 0,
};

/** Draw a line; icicles fall from ten points along it, in the order it was drawn. */
export const ICICLES: SpellDef = {
  kind: SpellKind.Drawn,
  manaCost: 1500,
  cooldownTicks: seconds(4),
  castTicks: 0,
  count: 1,
  fanAngle: 0,
  speed: 0, // they just drop
  inheritVelocityPct: 0,
  minSpeedPct: 100,
  maxSpeedPct: 100,
  gravity: pxPerSec2(2107),
  size: px(34), // the drawn spike touching the drawn player counts, head included
  tail: px(21), // with size, the length it is drawn at
  terrainSize: px(12),
  lifetimeTicks: seconds(3),
  directDamage: 10,
  directKnockback: 0,
  freezeTicks: seconds(2.5),
  freezePct: 30,
  shatterPct: 0,
  onTerrain: TerrainHit.Vanish,
  splashRadius: 0,
  splashHeight: 0,
  splashDamage: 0,
  splashKnockback: 0,
  terrainGraceTicks: seconds(0.35),
  immuneTicks: 0,
  drawMinTicks: 8, // 0.13 s: short enough for a hasty flick in a fight
  drawMaxTicks: seconds(2), // plenty; every point drawn is sent to everybody 60 times a second
  drawRange: px(1000), // about the corner of a full HD screen
  drawMinSpan: px(120), // between the ends, or a small circle would drop ten spikes on one player
  drawCount: 10,
  drawSpreadTicks: seconds(0.75),
};

/** Straight down, hitting whoever is in the way, with a shockwave on landing. */
export const SLAM: SpellDef = {
  kind: SpellKind.Slam,
  manaCost: 2000,
  cooldownTicks: seconds(6),
  castTicks: 0,
  count: 1,
  fanAngle: 0,
  speed: pxPerSec(600), // a little faster than a dash
  inheritVelocityPct: 0,
  minSpeedPct: 100,
  maxSpeedPct: 100,
  gravity: 0,
  size: px(80), // as wide as the V around the caster is drawn
  tail: px(54), // the V is 2.5 players tall
  terrainSize: px(16),
  lifetimeTicks: seconds(5),
  directDamage: 30,
  directKnockback: pxPerSec(380),
  freezeTicks: 0,
  freezePct: 0,
  shatterPct: 0,
  onTerrain: TerrainHit.Explode,
  splashRadius: px(125),
  splashHeight: px(72), // two players tall
  splashDamage: 20,
  splashKnockback: pxPerSec(260),
  terrainGraceTicks: 0,
  immuneTicks: seconds(0.3),
  drawMinTicks: 0,
  drawMaxTicks: 0,
  drawRange: 0,
  drawMinSpan: 0,
  drawCount: 0,
  drawSpreadTicks: 0,
};

/**
 * Every spell in the game. A spell's id is its index in SPELLS and in
 * SimConfig.spells: it goes over the wire, so append only.
 */
export const SpellId = { Fireball: 0, Icicles: 1, Slam: 2 } as const;
export type SpellId = (typeof SpellId)[keyof typeof SpellId];

const BY_ID: Readonly<Record<SpellId, SpellDef>> = {
  [SpellId.Fireball]: FIREBALL,
  [SpellId.Icicles]: ICICLES,
  [SpellId.Slam]: SLAM,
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
  { button: Button.Cast3, spell: 'spell2', cooldown: 'cooldown2' },
  { button: Button.Cast4, spell: 'spell3', cooldown: 'cooldown3' },
  { button: Button.Cast5, spell: 'spell4', cooldown: 'cooldown4' },
] as const;
export type SpellSlot = (typeof SPELL_SLOTS)[number];

/** The slot a player has a spell in. Don't assume one: any spell can be in any slot. */
export const slotOf = (p: Readonly<Record<SpellSlot['spell'], number>>, spell: SpellId): SpellSlot | undefined => SPELL_SLOTS.find((s) => p[s.spell] === spell);

/** Spell ids by slot. Missing slots are empty. */
export type Loadout = readonly number[];

export const DEFAULT_LOADOUT: Loadout = [SpellId.Fireball, SpellId.Icicles];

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

/** A loadout (one entry per slot) with more spells in the next free slots. Those already in it, that don't exist or don't fit are left out. */
export function addSpells(loadout: Loadout, spells: readonly number[], spellCount: number): Loadout {
  const out = [...loadout];
  for (const id of spells) {
    const free = out.indexOf(NO_SPELL);
    if (free >= 0 && id < spellCount && !out.includes(id)) out[free] = id;
  }
  return out;
}
