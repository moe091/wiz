import { ONE, assertInt, px, pxPerSec, pxPerSec2, seconds } from './fixed.js';
import { hashInt32 } from './hash.js';

/**
 * Movement tuning, all integers in world units and ticks. Config is not part
 * of the snapshot: every peer must run with identical values.
 */
export interface PlayerConfig {
  readonly width: number;
  readonly height: number;

  readonly maxRunSpeed: number;
  readonly groundAccel: number;
  /** Slows you on the ground with nothing held, and bleeds off speed above maxRunSpeed. */
  readonly groundDecel: number;
  readonly airAccel: number;
  /** Slows you in the air with nothing held, and bleeds off speed above maxRunSpeed / maxFallSpeed. */
  readonly airDecel: number;

  readonly gravity: number;
  readonly maxFallSpeed: number;
  readonly jumpSpeed: number;
  /** Gravity multiplier while rising with jump released (variable jump height). */
  readonly jumpReleaseGravityMul: number;
  readonly coyoteTicks: number;
  readonly jumpBufferTicks: number;
  readonly dropThroughTicks: number;

  /** Steepest walkable/climbable slope as rise per 100 run (120 ≈ 50°). */
  readonly maxSlopePct: number;
  /** Ground counts as walkable when its normal's -y (Q16) is at least this. Must agree with maxSlopePct. */
  readonly walkableNormalY: number;

  readonly maxMana: number;
  readonly manaRegenPerTick: number;
  readonly manaRegenDelayTicks: number;

  readonly levitateDrainPerTick: number;
  /** Vertical speed levitation steers toward (negative rises). */
  readonly levitateTargetVy: number;
  readonly levitateAccel: number;
  /**
   * 1: holding Jump while airborne also levitates, taking over once the jump's
   * rise slows to levitation's own rise speed (so there is no sag at the apex).
   */
  readonly jumpHoldLevitates: number;

  /** Dash speed in the held direction (diagonals are normalized). */
  readonly dashSpeed: number;
  /** How fast a dash turns toward the held direction, in AIM_STEPS units per tick. Turning costs no speed. */
  readonly dashTurn: number;
  /** How fast a dash brakes into a straight reversal, and regains speed lost to walls (units/tick per tick). */
  readonly dashAccel: number;
  /** Same as dashAccel, but while airborne. */
  readonly dashAirAccel: number;
  readonly dashTicks: number;
  readonly dashCooldownTicks: number;
  readonly dashManaCost: number;
  /** Percentage of velocity kept when a dash ends (100: it carries on, slowed only by airDecel / groundDecel). */
  readonly dashEndSpeedPct: number;

  readonly maxHp: number;
  /** Ticks dead before respawning. */
  readonly respawnTicks: number;
  /** Ticks after respawning during which the player takes no damage or knockback. */
  readonly spawnProtectTicks: number;
  /**
   * Lag compensation: hits are checked against targets as they were
   * rewindPct% of the shooter's view delay ago (0 = no rewind, 100 = exactly
   * what the shooter saw), capped at maxRewindTicks.
   */
  readonly rewindPct: number;
  readonly maxRewindTicks: number;
}

/** What a projectile does when it touches terrain. */
export const TerrainHit = { Vanish: 0, Explode: 1 } as const;

/**
 * A castable spell. Flat and integer-only so it serializes into the config
 * the server sends (and hashes). New spells are mostly new data; behaviour
 * that data can't express gets a new `kind`.
 */
export interface SpellDef {
  /** Behaviour family. 0 = projectile. */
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
  /** Side of the square hitbox, in units. */
  readonly size: number;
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
  'inheritVelocityPct', 'minSpeedPct', 'maxSpeedPct',
] as const satisfies readonly (keyof SpellDef)[];

type MissingSpellKey = Exclude<keyof SpellDef, (typeof SPELL_KEYS)[number]>;
const _allSpellKeys: MissingSpellKey extends never ? true : MissingSpellKey = true;
void _allSpellKeys;

export const FIREBALL: SpellDef = {
  kind: 0,
  manaCost: 1500,
  cooldownTicks: seconds(0.4),
  castTicks: 0,
  speed: pxPerSec(750),
  inheritVelocityPct: 90,
  minSpeedPct: 80,
  maxSpeedPct: 180,
  gravity: pxPerSec2(240),
  size: px(16),
  lifetimeTicks: seconds(3),
  directDamage: 25,
  directKnockback: pxPerSec(250),
  onTerrain: TerrainHit.Explode,
  splashRadius: px(72),
  splashDamage: 15,
  splashKnockback: pxPerSec(700),
};

/** Slot i casts spells[i]. */
export const DEFAULT_SPELLS: readonly SpellDef[] = [FIREBALL];

/** Position history kept per player for lag compensation (ticks). */
export const HISTORY_TICKS = 10;

export interface SimConfig {
  readonly player: PlayerConfig;
  readonly spells: readonly SpellDef[];
}

export const DEFAULT_PLAYER_CONFIG: PlayerConfig = {
  width: px(20),
  height: px(36),

  maxRunSpeed: pxPerSec(300),
  groundAccel: pxPerSec2(3000),
  groundDecel: pxPerSec2(3600),
  airAccel: pxPerSec2(1800),
  airDecel: pxPerSec2(900),

  // 20% less gravity than the first pass; jump speed scaled by sqrt(0.8) keeps the jump height.
  gravity: pxPerSec2(1920),
  maxFallSpeed: pxPerSec(800),
  jumpSpeed: pxPerSec(626),
  jumpReleaseGravityMul: 2,
  coyoteTicks: 6,
  jumpBufferTicks: 6,
  dropThroughTicks: 12,

  maxSlopePct: 120,
  walkableNormalY: Math.round(ONE * 0.638), // cos(atan(1.2)) ≈ 0.640, slightly lenient

  maxMana: 10000,
  manaRegenPerTick: 100,
  manaRegenDelayTicks: seconds(0.75),

  levitateDrainPerTick: 60,
  levitateTargetVy: pxPerSec(-240),
  levitateAccel: pxPerSec2(2400),
  jumpHoldLevitates: 1,

  dashSpeed: pxPerSec(910),
  dashTurn: 60, // about 5° per tick: a right angle takes over half the dash (0.3 s)
  // Reverses a full-speed dash in about 7 ticks on the ground, a third of a second in the air.
  dashAccel: pxPerSec2(16800),
  dashAirAccel: pxPerSec2(5500),
  dashTicks: seconds(0.5),
  dashCooldownTicks: seconds(1),
  dashManaCost: 2500,
  dashEndSpeedPct: 100,

  maxHp: 100,
  respawnTicks: seconds(3),
  spawnProtectTicks: seconds(1),
  rewindPct: 50,
  maxRewindTicks: 8,
};

export interface ConfigOverrides {
  player?: Partial<PlayerConfig>;
  /** Replaces the spell list (slot i casts spells[i]). */
  spells?: readonly SpellDef[];
}

export const MAX_SPELLS = 8;

export function makeConfig(overrides: ConfigOverrides = {}): SimConfig {
  const player = { ...DEFAULT_PLAYER_CONFIG, ...overrides.player };
  for (const [k, v] of Object.entries(player)) assertInt(`player.${k}`, v);
  if (player.width <= 0 || player.height <= 0) throw new RangeError('player size must be positive');
  if (player.maxHp <= 0) throw new RangeError('maxHp must be positive');
  if (player.rewindPct < 0 || player.rewindPct > 100) throw new RangeError('rewindPct must be 0..100');
  if (player.maxRewindTicks < 0 || player.maxRewindTicks >= HISTORY_TICKS) {
    throw new RangeError(`maxRewindTicks must be 0..${HISTORY_TICKS - 1}`);
  }
  const spells = (overrides.spells ?? DEFAULT_SPELLS).map((s) => ({ ...s }));
  if (spells.length > MAX_SPELLS) throw new RangeError(`at most ${MAX_SPELLS} spells`);
  spells.forEach((s, i) => {
    for (const k of SPELL_KEYS) assertInt(`spells[${i}].${k}`, s[k]);
    if (s.size <= 0 || s.size > player.height) throw new RangeError(`spells[${i}].size must be 1..player height`);
    if (s.splashRadius < 0 || s.lifetimeTicks <= 0) throw new RangeError(`spells[${i}] has invalid radius or lifetime`);
    if (s.minSpeedPct < 1 || s.maxSpeedPct < s.minSpeedPct) {
      throw new RangeError(`spells[${i}] needs 1 <= minSpeedPct <= maxSpeedPct`);
    }
  });
  return { player, spells };
}

/**
 * Wire order of PlayerConfig. The server sends config as these values, and
 * peers compare hashConfig() so nobody can play with different physics.
 * Append only; bump CONFIG_VERSION on any change.
 */
export const PLAYER_CONFIG_KEYS = [
  'width', 'height', 'maxRunSpeed', 'groundAccel', 'groundDecel', 'airAccel', 'airDecel',
  'gravity', 'maxFallSpeed', 'jumpSpeed', 'jumpReleaseGravityMul', 'coyoteTicks', 'jumpBufferTicks',
  'dropThroughTicks', 'maxSlopePct', 'walkableNormalY', 'maxMana', 'manaRegenPerTick',
  'manaRegenDelayTicks', 'levitateDrainPerTick', 'levitateTargetVy', 'levitateAccel',
  'jumpHoldLevitates', 'dashSpeed', 'dashTicks', 'dashCooldownTicks', 'dashManaCost', 'dashEndSpeedPct',
  'maxHp', 'respawnTicks', 'spawnProtectTicks', 'rewindPct', 'maxRewindTicks', 'dashAccel', 'dashTurn',
  'dashAirAccel',
] as const satisfies readonly (keyof PlayerConfig)[];

type MissingConfigKey = Exclude<keyof PlayerConfig, (typeof PLAYER_CONFIG_KEYS)[number]>;
// Compile error if a PlayerConfig field is missing from PLAYER_CONFIG_KEYS.
const _allConfigKeys: MissingConfigKey extends never ? true : MissingConfigKey = true;
void _allConfigKeys;

export const CONFIG_VERSION = 9;

/** Layout: version, player keys, spell count, spells (SPELL_KEYS each). */
export function writeConfig(cfg: SimConfig): Int32Array {
  const P = PLAYER_CONFIG_KEYS.length, S = SPELL_KEYS.length;
  const out = new Int32Array(2 + P + cfg.spells.length * S);
  out[0] = CONFIG_VERSION;
  PLAYER_CONFIG_KEYS.forEach((k, i) => (out[1 + i] = cfg.player[k]));
  out[1 + P] = cfg.spells.length;
  cfg.spells.forEach((s, j) => SPELL_KEYS.forEach((k, i) => (out[2 + P + j * S + i] = s[k])));
  return out;
}

/** Validates like makeConfig; throws on a version or length mismatch. */
export function readConfig(data: Int32Array): SimConfig {
  const P = PLAYER_CONFIG_KEYS.length, S = SPELL_KEYS.length;
  if (data[0] !== CONFIG_VERSION) throw new RangeError(`config version ${data[0]} != ${CONFIG_VERSION}`);
  const n = data[1 + P] ?? -1;
  if (n < 0 || n > MAX_SPELLS || data.length !== 2 + P + n * S) throw new RangeError('config length mismatch');
  const player: Partial<Record<keyof PlayerConfig, number>> = {};
  PLAYER_CONFIG_KEYS.forEach((k, i) => (player[k] = data[1 + i]!));
  const spells: SpellDef[] = [];
  for (let j = 0; j < n; j++) {
    const s: Partial<Record<keyof SpellDef, number>> = {};
    SPELL_KEYS.forEach((k, i) => (s[k] = data[2 + P + j * S + i]!));
    spells.push(s as SpellDef);
  }
  return makeConfig({ player, spells });
}

export function hashConfig(cfg: SimConfig): number {
  return hashInt32(writeConfig(cfg));
}
