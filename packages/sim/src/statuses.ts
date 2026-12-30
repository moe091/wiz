import type { PlayerConfig } from './config.js';
import { idiv } from './fixed.js';
import type { PlayerState } from './state.js';

/*
 * Statuses: what a player is under for a while, such as frozen. While one
 * lasts it changes stats (statsOf), like an upgrade does for a whole round.
 * Code that needs to know whether somebody is frozen asks here, never what
 * did it to them.
 */

/** Over the wire in snapshots, so append only. */
export const StatusId = {
  /** Slower by power %. Jumps keep their height, so nobody gets stuck. */
  Frozen: 0,
  /** Heals for power % of the damage dealt, on top of other lifesteal. */
  Vengeful: 1,
  /** Runs power % faster. */
  Fleeing: 2,
  /** Was frozen a moment ago, until a hit broke it: more such hits count as if they still were. */
  Shattered: 3,
  /** Hits push, but do nothing else (combat.ts). */
  Immune: 4,
  /** Can't move by themself: the movement keys do nothing (player.ts), nor can they slam. */
  Staggered: 5,
  /** Has parried: the next projectile they release that can take it is faster, bigger and hurts more (chargedSpell), and uses it up. */
  Charged: 6,
} as const;
export type StatusId = (typeof StatusId)[keyof typeof StatusId];

export interface Status {
  readonly id: StatusId;
  /** The first tick without it. */
  readonly until: number;
  /** How strong it is. What of: see StatusId. */
  readonly power: number;
}

/** What gives somebody a status. */
export interface StatusGrant {
  readonly status: StatusId;
  readonly ticks: number;
  readonly power: number;
}

/** Changes to a stat for each point of power. */
interface PowerChange {
  readonly stat: keyof PlayerConfig;
  readonly pct: number;
  readonly add: number;
}

const CHANGES: Readonly<Record<StatusId, readonly PowerChange[]>> = {
  [StatusId.Frozen]: (['maxRunSpeed', 'dashSpeed', 'levitateTargetVy'] as const).map((stat) => ({ stat, pct: -1, add: 0 })),
  [StatusId.Vengeful]: [{ stat: 'lifestealPct', pct: 0, add: 1 }],
  [StatusId.Fleeing]: [{ stat: 'maxRunSpeed', pct: 1, add: 0 }],
  [StatusId.Shattered]: [],
  [StatusId.Immune]: [],
  [StatusId.Staggered]: [],
  [StatusId.Charged]: [],
};

/** As the ticks of a status: it lasts until something ends it. */
export const UNTIL_USED = 0x7fffffff;

/** Even the strongest: a stat that is lowered never gets to nothing. */
export const MAX_STATUS_POWER = 90;

export const isStatus = (id: number): id is StatusId => id in CHANGES;

export function checkGrant(what: string, { status, ticks, power }: StatusGrant): void {
  if (!isStatus(status)) throw new RangeError(`${what} gives an unknown status`);
  if (!(ticks > 0 && power > 0 && power <= MAX_STATUS_POWER)) throw new RangeError(`${what} has an invalid time or power`);
}

export const statusOf = (p: Pick<PlayerState, 'statuses'>, id: StatusId): Status | undefined => p.statuses.find((s) => s.id === id);

/** Puts a player under a status from `tick` on. One that is under way gives way to a stronger one, or an equal one that lasts longer. */
export function giveStatus(p: PlayerState, { status, ticks, power }: StatusGrant, tick: number): void {
  const old = statusOf(p, status), until = Math.min(UNTIL_USED, tick + ticks);
  if (old && (old.power > power || (old.power === power && old.until >= until))) return;
  p.statuses = [...p.statuses.filter((s) => s !== old), { id: status, until, power }];
}

export function endStatus(p: PlayerState, id: StatusId): void {
  p.statuses = p.statuses.filter((s) => s.id !== id);
}

/** Ends those that are over. */
export function expireStatuses(p: PlayerState, tick: number): void {
  if (p.statuses.some((s) => s.until <= tick)) p.statuses = p.statuses.filter((s) => s.until > tick);
}

/** Stats as they are under these statuses. */
export function underStatuses(stats: PlayerConfig, statuses: readonly Status[]): PlayerConfig {
  const out: { -readonly [K in keyof PlayerConfig]: number } = { ...stats };
  for (const { id, power } of statuses) {
    for (const { stat, pct, add } of CHANGES[id]) out[stat] = idiv(out[stat] * (100 + pct * power), 100) + add * power;
  }
  return out;
}
