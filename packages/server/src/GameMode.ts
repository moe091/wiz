import { TICK_RATE } from '@wiz/sim';
import type { ScoreRow } from '@wiz/protocol';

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
  /** Ends the round before time runs out (score limits, last one standing). */
  isDecided?(ranked: readonly ScoreRow[]): boolean;
}

/** Free-for-all: most kills when time runs out, then fewest deaths, then most damage. */
export function freeForAll(roundTicks = 5 * 60 * TICK_RATE): GameMode {
  return {
    id: 'ffa',
    roundTicks,
    compare: (a, b) => b.kills - a.kills || a.deaths - b.deaths || b.damage - a.damage,
  };
}
