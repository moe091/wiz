import { TICK_RATE, seconds, type ConfigOverrides } from '@wiz/sim';
import type { ScoreRow } from '@wiz/protocol';

/** What a side has done in a round. */
export interface SideTotals {
  readonly kills: number;
  /** Health taken from others. */
  readonly damage: number;
  readonly shrines: number;
}

/**
 * The rules of a round that aren't physics: when it ends and who is
 * winning. Fed by the scoreboard, never by the sim's internals, so a mode
 * can't affect prediction.
 */
export interface GameMode {
  /** Sent to clients, which may show different UI per mode. */
  readonly id: string;
  /** When the round ends at the latest, or null when only points end it. */
  readonly roundTicks: number | null;
  /** The first side with this many team points wins the round at once. */
  readonly pointsToWin?: number;
  /** What scores differently in a round in which the largest side has this many players. */
  forSideSize?(players: number): Pick<GameMode, 'pointsToWin' | 'teamPoints'>;
  /** What its physics and rules in the simulation are like, where they differ from the usual. */
  readonly config?: ConfigOverrides;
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

/**
 * Team points that win a round, and that a shrine is worth. Players on their
 * own score far slower than teams; with these numbers both take 3 to 5 minutes.
 */
const TEAMS = { pointsToWin: 200, shrine: 50 }, SOLO = { pointsToWin: 80, shrine: 30 };
const POINTS_PER_KILL = 5, POINTS_PER_ASSIST = 3, DAMAGE_PER_POINT = 20;
/** Player score for being there when your side claims a shrine. */
const SCORE_PER_SHRINE = 15;
/** Wait after dying: at the start of a round, and the longest, reached after a while. */
const RESPAWN = { first: seconds(4), last: seconds(10), after: seconds(180) };

export interface ShrineBattleOptions {
  /** Default: depends on the size of the sides. */
  readonly pointsToWin?: number | undefined;
  /** Ends a round that nobody has won by then. Default: no limit. */
  readonly roundTicks?: number | null;
}

/** The main mode, docs/GAME_MODE.md: sides fight over shrines. The numbers of the shrines are in the sim's DEFAULT_RULES. */
export function shrineBattle(options: ShrineBattleOptions = {}): GameMode {
  const { roundTicks = null } = options;
  const scoring = (points: typeof TEAMS) => ({
    pointsToWin: options.pointsToWin ?? points.pointsToWin,
    teamPoints: ({ shrines, kills, damage }: SideTotals): number => shrines * points.shrine + kills * POINTS_PER_KILL + Math.floor(damage / DAMAGE_PER_POINT),
  });
  return {
    id: 'shrines',
    roundTicks,
    ...scoring(TEAMS),
    forSideSize: (players) => scoring(players > 1 ? TEAMS : SOLO),
    config: { player: { respawnTicks: RESPAWN.first }, rules: { shrines: 1, lateAfterTicks: RESPAWN.after, lateRespawnTicks: RESPAWN.last - RESPAWN.first } },
    compare: (a, b) => b.shrines - a.shrines || byKills(a, b),
    playerScore: ({ shrines, kills, assists, damage }) => shrines * SCORE_PER_SHRINE + kills * POINTS_PER_KILL + assists * POINTS_PER_ASSIST + Math.floor(damage / DAMAGE_PER_POINT),
  };
}
