import { seconds, assertInt, idiv } from './fixed.js';
import type { PlayerConfig, SimConfig } from './config.js';
import { checkGrant, underStatuses, type StatusGrant } from './statuses.js';
import type { PlayerState } from './state.js';

/**
 * What upgrades do. They are data, like spells: changes to a player's
 * stats, and statuses they get on certain occasions. Which ones there are is
 * in catalogue.ts. The state holds only which ones a player has; what they
 * add up to is derived from that, so prediction and rollback need nothing extra.
 */
export interface StatChange {
  readonly stat: keyof PlayerConfig;
  /** Percent more (or less, below 0). Several compound: two of -10 leave 81%. */
  readonly pct: number;
  /** Added after that. */
  readonly add: number;
}

/** All that an upgrade does. */
export interface UpgradeEffects {
  readonly stats: readonly StatChange[];
  /** Statuses it puts its owner under whenever somebody hurts them. */
  readonly whenHurt: readonly StatusGrant[];
}

/**
 * Stats everybody shares whatever they have picked: the level and the bodies
 * in it are built around them, and lag compensation has to be fair.
 */
const SHARED_STATS: ReadonlySet<keyof PlayerConfig> = new Set(['width', 'height', 'maxSlopePct', 'walkableNormalY', 'maxRewindTicks']);

/** Health is kept to this fraction, so that small changes to damage and slow healing count in full. */
export const HP_FRACTIONS = 6000;

/** Regeneration for this much health a second. */
export const hpPerSecond = (hp: number): number => idiv(hp * HP_FRACTIONS, seconds(1));

/** Bounds on what can be configured and carried, to keep messages and snapshots small. */
export const MAX_UPGRADES = 256;
export const MAX_STAT_CHANGES = 8;
export const MAX_GRANTS = 4;
export const MAX_BUILD = 32;

/** What a player has picked: upgrade ids. The same one can be in it more than once, if it stacks. Never changed in place. */
export type Build = readonly number[];

export function checkUpgrades(upgrades: readonly UpgradeEffects[]): void {
  if (upgrades.length > MAX_UPGRADES) throw new RangeError(`at most ${MAX_UPGRADES} upgrades`);
  upgrades.forEach(({ stats, whenHurt }, i) => {
    if (stats.length > MAX_STAT_CHANGES) throw new RangeError(`upgrades[${i}] changes more than ${MAX_STAT_CHANGES} stats`);
    if (whenHurt.length > MAX_GRANTS) throw new RangeError(`upgrades[${i}] gives more than ${MAX_GRANTS} statuses`);
    for (const g of whenHurt) {
      assertInt(`upgrades[${i}] ticks`, g.ticks);
      assertInt(`upgrades[${i}] power`, g.power);
      checkGrant(`upgrades[${i}]`, g);
    }
    for (const { stat, pct, add } of stats) {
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

/** What a build adds up to. */
interface Derived {
  readonly stats: PlayerConfig;
  readonly whenHurt: readonly StatusGrant[];
  /** The stats under each combination of statuses there has been. */
  readonly under: Map<string, PlayerConfig>;
}

const derived = new WeakMap<SimConfig, Map<string, Derived>>();

function deriveFor(config: SimConfig, build: Build): Derived {
  let known = derived.get(config);
  if (!known) derived.set(config, (known = new Map()));
  const key = build.join();
  let d = known.get(key);
  if (!d) known.set(key, (d = derive(config, build)));
  return d;
}

function derive(config: SimConfig, build: Build): Derived {
  const stats: { -readonly [K in keyof PlayerConfig]: number } = { ...config.player }, whenHurt: StatusGrant[] = [];
  for (const id of build) {
    const effects = config.upgrades[id];
    if (!effects) continue;
    for (const { stat, pct, add } of effects.stats) stats[stat] = idiv(stats[stat] * (100 + pct), 100) + add;
    whenHurt.push(...effects.whenHurt);
  }
  return { stats: build.length > 0 ? stats : config.player, whenHurt, under: new Map() };
}

/** A player's stats now: the config's, changed by the upgrades they have and the statuses they are under. */
export function statsOf(config: SimConfig, p: Pick<PlayerState, 'upgrades' | 'statuses'>): PlayerConfig {
  if (p.upgrades.length === 0 && p.statuses.length === 0) return config.player;
  const { stats, under } = deriveFor(config, p.upgrades);
  if (p.statuses.length === 0) return stats;
  const key = p.statuses.map((s) => `${s.id}:${s.power}`).join();
  let now = under.get(key);
  if (!now) under.set(key, (now = underStatuses(stats, p.statuses)));
  return now;
}

/** The statuses a player's upgrades put them under when somebody hurts them. */
export function whenHurt(config: SimConfig, p: Pick<PlayerState, 'upgrades'>): readonly StatusGrant[] {
  return p.upgrades.length === 0 ? [] : deriveFor(config, p.upgrades).whenHurt;
}
