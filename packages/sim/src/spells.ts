import { assertInt, idiv, px, pxPerSec, pxPerSec2, seconds } from './fixed.js';
import { AIM_STEPS, Button } from './input.js';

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
  /** Hold to keep a cone going at the pointer, standing still (fields.ts). Each pulse costs manaCost; the cooldown begins when it ends. */
  Channel: 3,
  /** The same, but a beam from the caster to the next wall, which follows the pointer as fast as it can turn. */
  Beam: 4,
} as const;
export type SpellKind = (typeof SpellKind)[keyof typeof SpellKind];

export const isSpellKind = (n: number): n is SpellKind => (Object.values(SpellKind) as number[]).includes(n);

/** Kinds that go on while their button is held (fields.ts). */
export type ChannelKind = typeof SpellKind.Channel | typeof SpellKind.Beam;
export const isChannel = (kind: number): kind is ChannelKind => kind === SpellKind.Channel || kind === SpellKind.Beam;

/** Beams turn in steps this much finer than AIM_STEPS. */
export const TURN_STEPS = 256;
/** Authoring helper: TURN_STEPS per tick. */
const degPerSec = (deg: number): number => idiv(deg * AIM_STEPS * TURN_STEPS, 360 * 60);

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
  /** A directly hit player stops dead, and can't move by themself for this long. 0: it doesn't stop them. */
  readonly staggerTicks: number;
  /** Direct hits deal this much more damage (%) to a frozen player, and end the freeze. 0: they leave it alone. */
  readonly shatterPct: number;
  /** 1: it flies on through players, hitting each of them once, and never explodes. */
  readonly pierce: number;
  /** 1: it destroys opponents' projectiles that it touches, without them exploding. Two of these destroy each other. */
  readonly parries: number;
  /** Destroying something with it takes this much (%) off its whole cooldown, once per cast. */
  readonly parryRefundPct: number;
  /** 1: destroying something with it charges its caster (StatusId.Charged). */
  readonly parryCharges: number;
  /** Released by somebody charged, which uses that up: this much faster and bigger, and more damage, direct and splash (%). All 0: it leaves the charge alone. */
  readonly chargedSpeedPct: number;
  readonly chargedSizePct: number;
  readonly chargedDamagePct: number;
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

  /** Drawn and channeled spells: furthest from the caster they can be placed, in units. */
  readonly range: number;

  // Drawn spells only, 0 for the rest. castTicks is the wait between letting go and the first projectile.

  /** Shortest hold that casts. Letting go earlier calls it off. */
  readonly drawMinTicks: number;
  /** The path stops growing after this, and waits for the button to be let go. */
  readonly drawMaxTicks: number;
  /** How far apart the two ends of the path have to be, in units. Anything less isn't cast, and costs nothing. */
  readonly drawMinSpan: number;
  /** Projectiles, evenly spaced along the path from its first point to its last. */
  readonly drawCount: number;
  /** Ticks over which they appear: one every drawSpreadTicks / drawCount. 0: all at once. */
  readonly drawSpreadTicks: number;

  // Channeled spells only, 0 for the rest. A cone has its tip where the pointer was and opens away from the caster.

  /** The longest it can go on. */
  readonly channelTicks: number;
  /** It hurts whoever is in it (directDamage) once in this many ticks. */
  readonly pulseTicks: number;
  /** Every pulse in a row that hits the same player deals this much more than the one before, so many times over. */
  readonly rampDamage: number;
  readonly rampSteps: number;
  /**
   * Kept up for at least this long, it ends in a blast when the button is let
   * go or its time is up (splashDamage and splashKnockback, the same all over
   * it). Called off by moving or casting, it doesn't. 0: it never does.
   */
  readonly burstAfterTicks: number;
  /** From then until it goes off: the warning. Long enough for the news to get to everybody. */
  readonly burstDelayTicks: number;
  /** It fills from where it begins outwards over this long. */
  readonly growTicks: number;
  /** From where it begins to the far end, and across that, in units. */
  readonly fieldLength: number;
  readonly fieldWidth: number;
  /** Beams: how fast it can turn (TURN_STEPS per tick), and how much of that it gains or loses in a tick. Its weight. */
  readonly turnSpeed: number;
  readonly turnAccel: number;
}

export const SPELL_KEYS = [
  'kind', 'manaCost', 'cooldownTicks', 'castTicks', 'speed', 'gravity', 'size', 'lifetimeTicks',
  'directDamage', 'directKnockback', 'onTerrain', 'splashRadius', 'splashDamage', 'splashKnockback',
  'inheritVelocityPct', 'minSpeedPct', 'maxSpeedPct', 'terrainSize',
  'terrainGraceTicks', 'drawMinTicks', 'drawMaxTicks', 'range', 'drawMinSpan', 'drawCount', 'drawSpreadTicks',
  'tail', 'freezeTicks', 'freezePct', 'count', 'fanAngle', 'shatterPct', 'splashHeight', 'immuneTicks',
  'channelTicks', 'pulseTicks', 'growTicks', 'fieldLength', 'fieldWidth',
  'rampDamage', 'rampSteps', 'burstAfterTicks', 'burstDelayTicks', 'turnSpeed', 'turnAccel',
  'staggerTicks', 'pierce', 'parries', 'parryRefundPct', 'parryCharges', 'chargedSpeedPct', 'chargedSizePct', 'chargedDamagePct',
] as const satisfies readonly (keyof SpellDef)[];

type MissingSpellKey = Exclude<keyof SpellDef, (typeof SPELL_KEYS)[number]>;
const _allSpellKeys: MissingSpellKey extends never ? true : MissingSpellKey = true;
void _allSpellKeys;

/** What a spell doesn't mention: it has no such thing. */
const PLAIN = {
  castTicks: 0, count: 1, fanAngle: 0, speed: 0, inheritVelocityPct: 0, minSpeedPct: 100, maxSpeedPct: 100, gravity: 0,
  tail: 0, directDamage: 0, directKnockback: 0, freezeTicks: 0, freezePct: 0, shatterPct: 0, staggerTicks: 0, pierce: 0, parries: 0, parryRefundPct: 0, parryCharges: 0, chargedSpeedPct: 0, chargedSizePct: 0, chargedDamagePct: 0, onTerrain: TerrainHit.Vanish,
  splashRadius: 0, splashHeight: 0, splashDamage: 0, splashKnockback: 0, terrainGraceTicks: 0, immuneTicks: 0,
  range: 0, drawMinTicks: 0, drawMaxTicks: 0, drawMinSpan: 0, drawCount: 0, drawSpreadTicks: 0,
  channelTicks: 0, pulseTicks: 0, growTicks: 0, fieldLength: 0, fieldWidth: 0,
  rampDamage: 0, rampSteps: 0, burstAfterTicks: 0, burstDelayTicks: 0, turnSpeed: 0, turnAccel: 0,
} as const;

export const FIREBALL: SpellDef = {
  ...PLAIN,
  kind: SpellKind.Projectile,
  manaCost: 1725,
  cooldownTicks: seconds(0.52),
  speed: pxPerSec(528),
  inheritVelocityPct: 90,
  minSpeedPct: 80,
  maxSpeedPct: 180,
  gravity: pxPerSec2(118),
  size: px(21), // a little bigger than it looks (render/spellLooks.ts), so near misses hit
  terrainSize: px(14),
  lifetimeTicks: seconds(3.8),
  directDamage: 20,
  directKnockback: pxPerSec(145),
  onTerrain: TerrainHit.Explode,
  splashRadius: px(144),
  splashDamage: 15,
  splashKnockback: pxPerSec(407),
  chargedSpeedPct: 30,
  chargedSizePct: 15,
  chargedDamagePct: 25,
};

/** Draw a line; icicles fall from ten points along it, in the order it was drawn. */
export const ICICLES: SpellDef = {
  ...PLAIN,
  kind: SpellKind.Drawn,
  manaCost: 1500,
  cooldownTicks: seconds(4),
  gravity: pxPerSec2(1783),
  size: px(34), // the drawn spike touching the drawn player counts, head included
  tail: px(21), // with size, the length it is drawn at
  terrainSize: px(12),
  lifetimeTicks: seconds(3),
  directDamage: 10,
  freezeTicks: seconds(2.5),
  freezePct: 30,
  terrainGraceTicks: seconds(0.38),
  drawMinTicks: 8, // 0.13 s: short enough for a hasty flick in a fight
  drawMaxTicks: seconds(2), // plenty; every point drawn is sent to everybody 60 times a second
  range: px(1000), // about the corner of a full HD screen
  drawMinSpan: px(120), // between the ends, or a small circle would drop ten spikes on one player
  drawCount: 10,
  drawSpreadTicks: seconds(0.75),
};

/** Straight down, hitting whoever is in the way, with a shockwave on landing. */
export const SLAM: SpellDef = {
  ...PLAIN,
  kind: SpellKind.Slam,
  manaCost: 2000,
  cooldownTicks: seconds(6),
  speed: pxPerSec(552), // faster than a dash
  size: px(80), // as wide as the V around the caster is drawn
  tail: px(54), // the V is 2.5 players tall
  terrainSize: px(16),
  lifetimeTicks: seconds(5),
  directDamage: 30,
  directKnockback: pxPerSec(350),
  onTerrain: TerrainHit.Explode,
  splashRadius: px(125),
  splashHeight: px(72), // two players tall
  splashDamage: 20,
  splashKnockback: pxPerSec(239),
  immuneTicks: seconds(0.3),
};

/** Not in the game at the moment: nobody starts with it and nothing gives it. Hold it to pour arcane energy out of a point: weak at first, but it wears down whoever stays in it, and ends with a blast. */
export const ARCANE_TORRENT: SpellDef = {
  ...PLAIN,
  kind: SpellKind.Channel,
  manaCost: 300, // a pulse
  cooldownTicks: seconds(1),
  size: px(8), // nothing flies
  terrainSize: px(6), // how close to a wall its tip gets
  lifetimeTicks: seconds(3),
  directDamage: 4, // the first pulse, then 5, 6, 7 and 8
  rampDamage: 1,
  rampSteps: 4,
  splashDamage: 15,
  splashKnockback: pxPerSec(420),
  burstAfterTicks: seconds(1),
  burstDelayTicks: seconds(0.2),
  range: px(500),
  channelTicks: seconds(3),
  pulseTicks: seconds(0.2),
  growTicks: seconds(0.33),
  fieldLength: px(180),
  fieldWidth: px(180),
};

/** Not in the game at the moment either. Hold it for a thick beam that follows the pointer, not faster than it can turn. Wears down whoever it is kept on. */
export const ARCANE_LASER: SpellDef = {
  ...PLAIN,
  kind: SpellKind.Beam,
  manaCost: 300, // a pulse
  cooldownTicks: seconds(1),
  size: px(8), // nothing flies
  terrainSize: px(8), // only its middle is stopped by walls, or it couldn't be fired along the ground
  lifetimeTicks: seconds(3),
  directDamage: 4, // the first pulse, then 5, 6 and 7: 99 if somebody stays in it for all of it
  rampDamage: 1,
  rampSteps: 3,
  channelTicks: seconds(3),
  pulseTicks: seconds(0.2),
  growTicks: seconds(0.2),
  fieldLength: px(1000), // past the corner of the screen
  fieldWidth: px(30),
  turnSpeed: degPerSec(75), // at 400 px, two and a half times as fast as people run; a dash still gets out
  turnAccel: degPerSec(12.5), // a tenth of a second to get there: some weight, and others can tell where it is going
};

/** A swing that sends a crescent a short way ahead. Stops people in their tracks, and cuts projectiles out of the air. */
export const SLASH: SpellDef = {
  ...PLAIN,
  kind: SpellKind.Projectile,
  manaCost: 1500,
  cooldownTicks: seconds(6),
  castTicks: 5, // the swing, 83 ms: the news is with the others before the slash is
  speed: pxPerSec(644), // a fireball: 528
  inheritVelocityPct: 100, // reaches as far from its caster when they run
  minSpeedPct: 25,
  maxSpeedPct: 200,
  size: px(80), // more than two players; drawn at its front
  terrainSize: px(10),
  lifetimeTicks: 12, // with half its size, 165 px
  directDamage: 20,
  staggerTicks: seconds(0.5),
  pierce: 1,
  parries: 1,
  parryRefundPct: 50,
  parryCharges: 1,
};

/**
 * Every spell in the game. A spell's id is its index in SPELLS and in
 * SimConfig.spells: it goes over the wire, so append only.
 */
export const SpellId = { Fireball: 0, Icicles: 1, Slam: 2, ArcaneTorrent: 3, ArcaneLaser: 4, Slash: 5 } as const;
export type SpellId = (typeof SpellId)[keyof typeof SpellId];

const BY_ID: Readonly<Record<SpellId, SpellDef>> = {
  [SpellId.Fireball]: FIREBALL,
  [SpellId.Icicles]: ICICLES,
  [SpellId.Slam]: SLAM,
  [SpellId.ArcaneTorrent]: ARCANE_TORRENT,
  [SpellId.ArcaneLaser]: ARCANE_LASER,
  [SpellId.Slash]: SLASH,
};
export const SPELLS: readonly SpellDef[] = Object.values(BY_ID); // integer keys come out in ascending order

/** Whether somebody charged uses that up by releasing this. Only launched projectiles do. */
export const takesCharge = (def: SpellDef): boolean => def.kind === SpellKind.Projectile && (def.chargedSpeedPct > 0 || def.chargedSizePct > 0 || def.chargedDamagePct > 0);

const chargedSpells = new WeakMap<SpellDef, SpellDef>();

/** A spell as it is when released charged. */
export function chargedSpell(def: SpellDef): SpellDef {
  let c = chargedSpells.get(def);
  if (!c) {
    const more = (value: number, pct: number): number => idiv(value * (100 + pct), 100);
    c = {
      ...def, speed: more(def.speed, def.chargedSpeedPct), size: more(def.size, def.chargedSizePct),
      directDamage: more(def.directDamage, def.chargedDamagePct), splashDamage: more(def.splashDamage, def.chargedDamagePct),
    };
    chargedSpells.set(def, c);
  }
  return c;
}

/** The spell a projectile flies and hits with: its caster's (spellOf), charged if it was released so. */
export const asReleased = (def: SpellDef | undefined, { charged }: { readonly charged: number }): SpellDef | undefined => (def && charged ? chargedSpell(def) : def);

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

export const DEFAULT_LOADOUT: Loadout = [SpellId.Fireball, SpellId.Slash];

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
