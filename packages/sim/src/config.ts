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
  readonly groundDecel: number;
  readonly airAccel: number;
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
  /** 1: holding Jump while airborne (after the jump's rise) also levitates. */
  readonly jumpHoldLevitates: number;

  readonly dashSpeed: number;
  readonly dashTicks: number;
  readonly dashCooldownTicks: number;
  readonly dashManaCost: number;
  /** Percentage of velocity kept when a dash ends. */
  readonly dashEndSpeedPct: number;
}

export interface SimConfig {
  readonly player: PlayerConfig;
}

export const DEFAULT_PLAYER_CONFIG: PlayerConfig = {
  width: px(20),
  height: px(36),

  maxRunSpeed: pxPerSec(300),
  groundAccel: pxPerSec2(3000),
  groundDecel: pxPerSec2(3600),
  airAccel: pxPerSec2(1800),
  airDecel: pxPerSec2(900),

  gravity: pxPerSec2(2400),
  maxFallSpeed: pxPerSec(900),
  jumpSpeed: pxPerSec(700),
  jumpReleaseGravityMul: 2,
  coyoteTicks: 6,
  jumpBufferTicks: 6,
  dropThroughTicks: 12,

  maxSlopePct: 120,
  walkableNormalY: Math.round(ONE * 0.638), // cos(atan(1.2)) ≈ 0.640, slightly lenient

  maxMana: 10000,
  manaRegenPerTick: 50,
  manaRegenDelayTicks: seconds(0.75),

  levitateDrainPerTick: 60,
  levitateTargetVy: pxPerSec(-240),
  levitateAccel: pxPerSec2(3000),
  jumpHoldLevitates: 1,

  dashSpeed: pxPerSec(1000),
  dashTicks: 10,
  dashCooldownTicks: seconds(0.5),
  dashManaCost: 2500,
  dashEndSpeedPct: 50,
};

export function makeConfig(overrides: { player?: Partial<PlayerConfig> } = {}): SimConfig {
  const player = { ...DEFAULT_PLAYER_CONFIG, ...overrides.player };
  for (const [k, v] of Object.entries(player)) assertInt(`player.${k}`, v);
  if (player.width <= 0 || player.height <= 0) throw new RangeError('player size must be positive');
  return { player };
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
] as const satisfies readonly (keyof PlayerConfig)[];

type MissingConfigKey = Exclude<keyof PlayerConfig, (typeof PLAYER_CONFIG_KEYS)[number]>;
// Compile error if a PlayerConfig field is missing from PLAYER_CONFIG_KEYS.
const _allConfigKeys: MissingConfigKey extends never ? true : MissingConfigKey = true;
void _allConfigKeys;

export const CONFIG_VERSION = 1;

export function writeConfig(cfg: SimConfig): Int32Array {
  const out = new Int32Array(1 + PLAYER_CONFIG_KEYS.length);
  out[0] = CONFIG_VERSION;
  PLAYER_CONFIG_KEYS.forEach((k, i) => (out[i + 1] = cfg.player[k]));
  return out;
}

/** Validates like makeConfig; throws on a version or length mismatch. */
export function readConfig(data: Int32Array): SimConfig {
  if (data[0] !== CONFIG_VERSION) throw new RangeError(`config version ${data[0]} != ${CONFIG_VERSION}`);
  if (data.length !== 1 + PLAYER_CONFIG_KEYS.length) throw new RangeError('config length mismatch');
  const player: Partial<Record<keyof PlayerConfig, number>> = {};
  PLAYER_CONFIG_KEYS.forEach((k, i) => (player[k] = data[i + 1]!));
  return makeConfig({ player });
}

export function hashConfig(cfg: SimConfig): number {
  return hashInt32(writeConfig(cfg));
}
