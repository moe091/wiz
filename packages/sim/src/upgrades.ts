import { seconds, assertInt, idiv } from './fixed.js';
import type { PlayerConfig, SimConfig } from './config.js';
import type { PlayerState } from './state.js';

/**
 * Upgrades are data, like spells: a list of changes to a player's stats. The
 * state holds only which ones a player has; what they add up to is derived
 * from that, so prediction and rollback need nothing extra.
 */
export interface StatChange {
  readonly stat: keyof PlayerConfig;
  /** Percent more (or less, below 0). Several compound: two of -10 leave 81%. */
  readonly pct: number;
  /** Added after that. */
  readonly add: number;
}

export type UpgradeDef = readonly StatChange[];

/**
 * Stats everybody shares whatever they have picked: the level and the bodies
 * in it are built around them, and lag compensation has to be fair.
 */
const SHARED_STATS: ReadonlySet<keyof PlayerConfig> = new Set(['width', 'height', 'maxSlopePct', 'walkableNormalY', 'maxRewindTicks']);

/** Health is kept to this fraction, so that small changes to damage and slow healing count in full. */
export const HP_FRACTIONS = 6000;

/** Regeneration for this much health a second. */
export const hpPerSecond = (hp: number): number => idiv(hp * HP_FRACTIONS, seconds(1));

const change = (stat: keyof PlayerConfig, by: { pct?: number; add?: number }): StatChange => ({ stat, pct: by.pct ?? 0, add: by.add ?? 0 });

/**
 * Every upgrade in the game. An upgrade's id is its index in UPGRADES and in
 * SimConfig.upgrades: it goes over the wire, so append only. These are
 * placeholders until the real ones are designed (docs/GAME_MODE.md).
 */
export const UpgradeId = { Swiftness: 0, Clarity: 1, Vitality: 2, Warding: 3, Renewal: 4, Leeching: 5, Quickstep: 6 } as const;
export type UpgradeId = (typeof UpgradeId)[keyof typeof UpgradeId];

const BY_ID: Readonly<Record<UpgradeId, UpgradeDef>> = {
  [UpgradeId.Swiftness]: [change('maxRunSpeed', { pct: 5 })],
  [UpgradeId.Clarity]: [change('manaRegenPerTick', { pct: 5 })],
  [UpgradeId.Vitality]: [change('maxHp', { add: 10 })],
  [UpgradeId.Warding]: [change('damageTakenPermille', { pct: -5 })],
  [UpgradeId.Renewal]: [change('hpRegenPerTick', { add: hpPerSecond(1) })],
  [UpgradeId.Leeching]: [change('lifestealPct', { add: 5 })],
  [UpgradeId.Quickstep]: [change('dashCooldownTicks', { pct: -10 })],
};
export const UPGRADES: readonly UpgradeDef[] = Object.values(BY_ID); // integer keys come out in ascending order

/** Bounds on what can be configured and carried, to keep messages and snapshots small. */
export const MAX_UPGRADES = 256;
export const MAX_STAT_CHANGES = 8;
export const MAX_BUILD = 32;

/** What a player has picked: upgrade ids. The same one can be in it more than once. Never changed in place. */
export type Build = readonly number[];

export function checkUpgrades(upgrades: readonly UpgradeDef[]): void {
  if (upgrades.length > MAX_UPGRADES) throw new RangeError(`at most ${MAX_UPGRADES} upgrades`);
  upgrades.forEach((changes, i) => {
    if (changes.length > MAX_STAT_CHANGES) throw new RangeError(`upgrades[${i}] changes more than ${MAX_STAT_CHANGES} stats`);
    for (const { stat, pct, add } of changes) {
      assertInt(`upgrades[${i}] ${stat} pct`, pct);
      assertInt(`upgrades[${i}] ${stat} add`, add);
      if (pct <= -100) throw new RangeError(`upgrades[${i}] takes away all of ${stat}`);
      if (SHARED_STATS.has(stat)) throw new RangeError(`upgrades[${i}]: ${stat} is the same for everybody`);
    }
  });
}

export function normalizeBuild(build: Build, upgradeCount: number): Build {
  if (build.length > MAX_BUILD) throw new RangeError(`at most ${MAX_BUILD} upgrades each`);
  for (const id of build) {
    assertInt('upgrade', id);
    if (id < 0 || id >= upgradeCount) throw new RangeError(`no upgrade ${id}`);
  }
  return [...build];
}

const derived = new WeakMap<SimConfig, Map<string, PlayerConfig>>();

/** A player's stats: the config's, changed by the upgrades they have. */
export function statsOf(config: SimConfig, p: Pick<PlayerState, 'upgrades'>): PlayerConfig {
  if (p.upgrades.length === 0) return config.player;
  let known = derived.get(config);
  if (!known) derived.set(config, (known = new Map()));
  const key = p.upgrades.join();
  let stats = known.get(key);
  if (!stats) known.set(key, (stats = derive(config, p.upgrades)));
  return stats;
}

function derive(config: SimConfig, build: Build): PlayerConfig {
  const stats: { -readonly [K in keyof PlayerConfig]: number } = { ...config.player };
  for (const id of build) {
    for (const { stat, pct, add } of config.upgrades[id] ?? []) stats[stat] = idiv(stats[stat] * (100 + pct), 100) + add;
  }
  return stats;
}
