import { TICK_RATE } from '@wiz/sim';
import type { ScoreRow } from '@wiz/protocol';

/** What a side has done in a round. */
export interface SideTotals {
  readonly kills: number;
  /** Health taken from others. */
  readonly damage: number;
}

/**
 * The rules of a round that aren't physics: how long it lasts and who is
 * winning. Fed by the scoreboard, never by the sim's internals, so a mode
 * can't affect prediction.
 */
export interface GameMode {
  /** Sent to clients, which may show different UI per mode. */
  readonly id: string;
  readonly roundTicks: number;
  /** Sort order for scores, best first; 0 means a tie. */
  compare(a: ScoreRow, b: ScoreRow): number;
  /** Set when sides play each other: what a side's deeds are worth. The one with the most points wins, not a player. */
  teamPoints?(side: SideTotals): number;
  /** How well someone played: earns them more upgrades to choose from. */
  playerScore?(row: ScoreRow): number;
  /** Ends the round before time runs out (score limits, last one standing). */
  isDecided?(ranked: readonly ScoreRow[]): boolean;
}

const byKills = (a: ScoreRow, b: ScoreRow): number => b.kills - a.kills || a.deaths - b.deaths || b.damage - a.damage;

/** Free-for-all: most kills when time runs out, then fewest deaths, then most damage. */
export function freeForAll(roundTicks = 5 * 60 * TICK_RATE): GameMode {
  return { id: 'ffa', roundTicks, compare: byKills };
}

const POINTS_PER_KILL = 5, POINTS_PER_ASSIST = 3, DAMAGE_PER_POINT = 20;

/** The main mode, docs/GAME_MODE.md. So far only the fighting: the shrines are still to come. */
export function shrineBattle(roundTicks = 3 * 60 * TICK_RATE): GameMode {
  return {
    id: 'shrines',
    roundTicks,
    compare: byKills,
    teamPoints: ({ kills, damage }) => kills * POINTS_PER_KILL + Math.floor(damage / DAMAGE_PER_POINT),
    playerScore: ({ kills, assists, damage }) => kills * POINTS_PER_KILL + assists * POINTS_PER_ASSIST + Math.floor(damage / DAMAGE_PER_POINT),
  };
}
