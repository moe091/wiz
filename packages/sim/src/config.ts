import { ONE, assertInt, px, pxPerSec, pxPerSec2, seconds } from './fixed.js';
import { hashInt32 } from './hash.js';
import { AIM_STEPS } from './input.js';
import { DEFAULT_LOADOUT, MAX_SHOTS, SPELLS, SPELL_KEYS, SPELL_SLOTS, SpellKind, chargedSpell, isChannel, isSpellKind, normalizeLoadout, type Loadout, type SpellDef } from './spells.js';
import { DEFAULT_RULES, RULES_KEYS, checkRules, type RulesConfig } from './rules.js';
import { UPGRADES } from './catalogue.js';
import { MAX_STATUS_POWER, type StatusGrant, type StatusId } from './statuses.js';
import { MAX_GRANTS, MAX_SPELL_CHANGES, MAX_STAT_CHANGES, changedSpells, checkUpgrades, type SpellChange, type StatChange, type UpgradeEffects } from './upgrades.js';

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
  /** How hard it pushes up toward that speed, from falling or rising slower. */
  readonly levitateAccel: number;
  /** How gently a faster rise (jump, upward dash) eases down to it. Well under gravity, so momentum carries. */
  readonly levitateRiseDrag: number;
  /**
   * While levitating (or holding Jump on the way up into it), how gently speed
   * above maxRunSpeed eases off if you keep going that way. Far under airDecel:
   * whoever throws themselves forward with a fireball gets to keep it a while.
   */
  readonly levitateDrag: number;
  /**
   * 1: holding Jump while airborne also levitates, taking over once the jump's
   * rise has slowed to jumpHoldFromVy.
   */
  readonly jumpHoldLevitates: number;
  /** Negative, and faster than levitateTargetVy: then the jump's momentum carries into levitation. */
  readonly jumpHoldFromVy: number;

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
  /**
   * How much of its sideways speed above maxRunSpeed a dash leaves you with (%),
   * at once when it ends: levitating would carry all of it too far.
   */
  readonly dashCarryPct: number;

  readonly maxHp: number;
  /** Health regained every tick, in HP_FRACTIONS of a point. */
  readonly hpRegenPerTick: number;
  /** Share of incoming damage that gets through, in thousandths. */
  readonly damageTakenPermille: number;
  /** Health regained, as a percentage of the damage dealt. */
  readonly lifestealPct: number;
  /** Added to how much their spells slow whom they freeze, in percentage points, and to how long. */
  readonly freezeBonusPct: number;
  readonly freezeBonusTicks: number;
  /** Ticks dead before respawning. */
  readonly respawnTicks: number;
  /** Ticks after respawning during which the player takes no damage or knockback. */
  readonly spawnProtectTicks: number;
  /**
   * Lag compensation: hits are checked against players where the caster saw
   * them, which is their view delay ago, but never further back than this.
   */
  readonly maxRewindTicks: number;
}

/** Position history kept per player for lag compensation (ticks). */
export const HISTORY_TICKS = 10;

export interface SimConfig {
  /** What every player starts from. Upgrades change it for each of them: statsOf(). */
  readonly player: PlayerConfig;
  /** Every castable spell, indexed by SpellId. */
  readonly spells: readonly SpellDef[];
  /** What every upgrade there is does, indexed by UpgradeId. */
  readonly upgrades: readonly UpgradeEffects[];
  /** What a player has equipped unless addPlayer says otherwise. One entry per slot. */
  readonly loadout: Loadout;
  readonly rules: RulesConfig;
}

// The pace of the game is one factor over all of these and the spells: to change
// it, scale speeds (and knockback) by it, accelerations by its square, dash time
// by its inverse, and dash turning by it. Heights and distances then stay what the levels are built for.
// Levitating upwards (its speed, push and drain) has a pace of its own and was left out the last time.
export const DEFAULT_PLAYER_CONFIG: PlayerConfig = {
  width: px(20),
  height: px(36),

  maxRunSpeed: pxPerSec(192),
  groundAccel: pxPerSec2(1226),
  groundDecel: pxPerSec2(1471),
  airAccel: pxPerSec2(736),
  airDecel: pxPerSec2(368),

  gravity: pxPerSec2(647),
  maxFallSpeed: pxPerSec(465),
  jumpSpeed: pxPerSec(363),
  jumpReleaseGravityMul: 2,
  coyoteTicks: 6,
  jumpBufferTicks: 6,
  dropThroughTicks: 13,

  maxSlopePct: 120,
  walkableNormalY: Math.round(ONE * 0.638), // cos(atan(1.2)) ≈ 0.640, slightly lenient

  maxMana: 10000,
  manaRegenPerTick: 100,
  manaRegenDelayTicks: seconds(0.75),

  levitateDrainPerTick: 46,
  levitateTargetVy: pxPerSec(-151),
  levitateAccel: pxPerSec2(1159),
  levitateRiseDrag: pxPerSec2(306),
  levitateDrag: pxPerSec2(93),
  jumpHoldLevitates: 1,
  jumpHoldFromVy: pxPerSec(-274),

  dashSpeed: pxPerSec(423),
  dashTurn: 42, // under 4° per tick: a right angle takes most of the dash (0.4 s)
  // Reverses a full-speed dash in about 8 ticks on the ground, 0.4 s in the air.
  dashAccel: pxPerSec2(6241),
  dashAirAccel: pxPerSec2(2043),
  dashTicks: seconds(0.55),
  dashCooldownTicks: seconds(3.5), // from the start of the dash
  dashManaCost: 0,
  dashCarryPct: 50,

  maxHp: 100,
  hpRegenPerTick: 0,
  damageTakenPermille: 1000,
  lifestealPct: 0,
  freezeBonusPct: 0,
  freezeBonusTicks: 0,
  respawnTicks: seconds(3),
  spawnProtectTicks: seconds(1),
  maxRewindTicks: 8,
};

export interface ConfigOverrides {
  player?: Partial<PlayerConfig>;
  /** Replaces the spell list (indexed by SpellId). */
  spells?: readonly SpellDef[];
  /** Replaces what upgrades do (indexed by UpgradeId). */
  upgrades?: readonly UpgradeEffects[];
  loadout?: Loadout;
  rules?: Partial<RulesConfig>;
}

export const MAX_SPELLS = 32;
/** Bound the size of a drawing in the state. */
export const MAX_DRAW_TICKS = 120;

function checkSpell(what: string, s: SpellDef, player: PlayerConfig): void {
  for (const k of SPELL_KEYS) assertInt(`${what}.${k}`, s[k]);
  if (s.chargedSpeedPct < 0 || s.chargedSizePct < 0 || s.chargedDamagePct < 0) throw new RangeError(`${what} can't get worse when charged`);
  if (!isSpellKind(s.kind)) throw new RangeError(`${what} has unknown kind ${s.kind}`);
  // Projectiles move in steps shorter than their size and terrainSize; what goes through players can be bigger than one.
  if (s.size <= 0 || (chargedSpell(s).size > player.height && s.kind !== SpellKind.Slam && !s.pierce)) throw new RangeError(`${what}.size must be 1..player height`);
  if (s.terrainSize <= 0 || s.terrainSize > player.height) throw new RangeError(`${what}.terrainSize must be 1..player height`);
  if (s.splashRadius < 0 || s.splashHeight < 0 || s.immuneTicks < 0 || s.lifetimeTicks <= 0) throw new RangeError(`${what} has invalid radius or lifetime`);
  if (s.minSpeedPct < 1 || s.maxSpeedPct < s.minSpeedPct) {
    throw new RangeError(`${what} needs 1 <= minSpeedPct <= maxSpeedPct`);
  }
  if (s.count < 1 || s.count > MAX_SHOTS || s.fanAngle < 0 || s.fanAngle >= AIM_STEPS) throw new RangeError(`${what} needs a count of 1..${MAX_SHOTS} and an angle below a full turn`);
  if (s.parryRefundPct < 0 || s.parryRefundPct > 100) throw new RangeError(`${what}.parryRefundPct must be 0..100`);
  if (s.staggerTicks < 0) throw new RangeError(`${what}.staggerTicks can't be negative`);
  if (s.shatterPct < 0) throw new RangeError(`${what} can't take damage away from the frozen`);
  if (s.tail < 0 || s.freezeTicks < 0 || s.freezePct < 0 || s.freezePct > MAX_STATUS_POWER) throw new RangeError(`${what} has an invalid tail or freeze`);
  if (isChannel(s.kind) && (s.pulseTicks < 1 || s.channelTicks < s.pulseTicks || s.growTicks < 1 || s.fieldLength < s.growTicks || s.fieldWidth < 2 || s.range < 0)) {
    throw new RangeError(`${what} needs a pulse, a time to grow, a length and a width`);
  }
  if (s.kind === SpellKind.Beam && (s.turnSpeed < 1 || s.turnAccel < 1)) throw new RangeError(`${what} can't turn`);
  if (s.rampSteps < 0 || s.burstAfterTicks < 0 || s.burstDelayTicks < 0) throw new RangeError(`${what} has an invalid ramp or blast`);
  if (s.kind === SpellKind.Drawn) {
    if (s.drawMinTicks < 1 || s.drawMaxTicks < s.drawMinTicks || s.drawMaxTicks > MAX_DRAW_TICKS) {
      throw new RangeError(`${what} needs 1 <= drawMinTicks <= drawMaxTicks <= ${MAX_DRAW_TICKS}`);
    }
    if (s.drawCount < 2 || s.drawCount > MAX_SHOTS) throw new RangeError(`${what}.drawCount must be 2..${MAX_SHOTS}`);
    if (s.castTicks < 0 || s.drawSpreadTicks < 0 || s.cooldownTicks + s.drawMinTicks < s.castTicks + s.drawSpreadTicks) {
      throw new RangeError(`${what} could be cast again before its last projectile has appeared`);
    }
  }
}

export function makeConfig(overrides: ConfigOverrides = {}): SimConfig {
  const player = { ...DEFAULT_PLAYER_CONFIG, ...overrides.player };
  for (const [k, v] of Object.entries(player)) assertInt(`player.${k}`, v);
  if (player.width <= 0 || player.height <= 0) throw new RangeError('player size must be positive');
  if (player.maxHp <= 0) throw new RangeError('maxHp must be positive');
  if (player.maxRewindTicks < 0 || player.maxRewindTicks >= HISTORY_TICKS) {
    throw new RangeError(`maxRewindTicks must be 0..${HISTORY_TICKS - 1}`);
  }
  const spells = (overrides.spells ?? SPELLS).map((s) => ({ ...s }));
  if (spells.length > MAX_SPELLS) throw new RangeError(`at most ${MAX_SPELLS} spells`);
  spells.forEach((s, i) => checkSpell(`spells[${i}]`, s, player));
  const upgrades = (overrides.upgrades ?? UPGRADES.map((u) => u.effects)).map((u) => ({ stats: u.stats.map((c) => ({ ...c })), spells: u.spells.map((c) => ({ ...c })), whenHurt: u.whenHurt.map((g) => ({ ...g })), gives: [...u.gives] }));
  checkUpgrades(upgrades);
  upgrades.forEach((u, i) => {
    if (u.spells.length > 0) changedSpells(spells, [u]).forEach((s, j) => checkSpell(`spells[${j}] with upgrades[${i}]`, s, player));
  });
  const rules = { ...DEFAULT_RULES, ...overrides.rules };
  checkRules(rules);
  return { rules, player, spells, upgrades, loadout: normalizeLoadout(overrides.loadout ?? DEFAULT_LOADOUT, spells.length) };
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
  'jumpHoldLevitates', 'dashSpeed', 'dashTicks', 'dashCooldownTicks', 'dashManaCost', 'dashCarryPct',
  'maxHp', 'respawnTicks', 'spawnProtectTicks', 'maxRewindTicks', 'dashAccel', 'dashTurn',
  'dashAirAccel', 'levitateRiseDrag', 'levitateDrag', 'jumpHoldFromVy',
  'hpRegenPerTick', 'damageTakenPermille', 'lifestealPct',
  'freezeBonusPct', 'freezeBonusTicks',
] as const satisfies readonly (keyof PlayerConfig)[];

type MissingConfigKey = Exclude<keyof PlayerConfig, (typeof PLAYER_CONFIG_KEYS)[number]>;
// Compile error if a PlayerConfig field is missing from PLAYER_CONFIG_KEYS.
const _allConfigKeys: MissingConfigKey extends never ? true : MissingConfigKey = true;
void _allConfigKeys;

export const CONFIG_VERSION = 32;

/**
 * Layout: version, player keys, rules, loadout (one per slot), spell count, spells
 * (SPELL_KEYS each), upgrade count, upgrades (number of changes, then stat,
 * pct and add of each; number of changes to spells, then spell, key, pct and add of
 * each; number of statuses when hurt, then status, ticks and power of each;
 * number of spells given, then each).
 */
export function writeConfig(cfg: SimConfig): Int32Array {
  return Int32Array.from([
    CONFIG_VERSION,
    ...PLAYER_CONFIG_KEYS.map((k) => cfg.player[k]),
    ...RULES_KEYS.map((k) => cfg.rules[k]),
    ...cfg.loadout,
    cfg.spells.length,
    ...cfg.spells.flatMap((s) => SPELL_KEYS.map((k) => s[k])),
    cfg.upgrades.length,
    ...cfg.upgrades.flatMap((u) => [
      u.stats.length, ...u.stats.flatMap((c) => [PLAYER_CONFIG_KEYS.indexOf(c.stat), c.pct, c.add]),
      u.spells.length, ...u.spells.flatMap((c) => [c.spell, SPELL_KEYS.indexOf(c.stat), c.pct, c.add]),
      u.whenHurt.length, ...u.whenHurt.flatMap((g) => [g.status, g.ticks, g.power]),
      u.gives.length, ...u.gives,
    ]),
  ]);
}

/** Validates like makeConfig; throws on a version or length mismatch. */
export function readConfig(data: Int32Array): SimConfig {
  if (data[0] !== CONFIG_VERSION) throw new RangeError(`config version ${data[0]} != ${CONFIG_VERSION}`);
  const rulesAt = 1 + PLAYER_CONFIG_KEYS.length, loadoutAt = rulesAt + RULES_KEYS.length, countAt = loadoutAt + SPELL_SLOTS.length, spellsAt = countAt + 1;
  const n = data[countAt] ?? -1;
  if (n < 0 || n > MAX_SPELLS || data.length <= spellsAt + n * SPELL_KEYS.length) throw new RangeError('config length mismatch');
  const player: Partial<Record<keyof PlayerConfig, number>> = {};
  PLAYER_CONFIG_KEYS.forEach((k, i) => (player[k] = data[1 + i]!));
  const rules = Object.fromEntries(RULES_KEYS.map((k, i) => [k, data[rulesAt + i]!]));
  const spells: SpellDef[] = [];
  for (let j = 0; j < n; j++) {
    const s: Partial<Record<keyof SpellDef, number>> = {};
    SPELL_KEYS.forEach((k, i) => (s[k] = data[spellsAt + j * SPELL_KEYS.length + i]!));
    spells.push(s as SpellDef);
  }
  return makeConfig({ player, rules, spells, upgrades: readUpgrades(data, spellsAt + n * SPELL_KEYS.length), loadout: [...data.subarray(loadoutAt, countAt)] });
}

/** The rest of the data, from `at` on. makeConfig checks what the numbers mean. */
function readUpgrades(data: Int32Array, at: number): UpgradeEffects[] {
  const next = (max: number): number => {
    const v = data[at++] ?? -1;
    if (v < 0 || v > max) throw new RangeError('malformed upgrades in config');
    return v;
  };
  const upgrades: UpgradeEffects[] = [];
  for (let left = next(data.length); left > 0; left--) {
    const stats: StatChange[] = [], spells: SpellChange[] = [], whenHurt: StatusGrant[] = [], gives: number[] = [];
    for (let k = next(MAX_STAT_CHANGES); k > 0; k--) {
      const stat = PLAYER_CONFIG_KEYS[next(PLAYER_CONFIG_KEYS.length - 1)]!;
      stats.push({ stat, pct: data[at++]!, add: data[at++]! });
    }
    for (let k = next(MAX_SPELL_CHANGES); k > 0; k--) {
      const spell = next(MAX_SPELLS), stat = SPELL_KEYS[next(SPELL_KEYS.length - 1)]!;
      spells.push({ spell, stat, pct: data[at++]!, add: data[at++]! });
    }
    for (let k = next(MAX_GRANTS); k > 0; k--) whenHurt.push({ status: data[at++] as StatusId, ticks: data[at++]!, power: data[at++]! });
    for (let k = next(SPELL_SLOTS.length); k > 0; k--) gives.push(next(MAX_SPELLS));
    upgrades.push({ stats, spells, whenHurt, gives });
  }
  if (at !== data.length) throw new RangeError('config length mismatch');
  return upgrades;
}

export function hashConfig(cfg: SimConfig): number {
  return hashInt32(writeConfig(cfg));
}
