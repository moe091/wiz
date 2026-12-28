import type { RoomFormat } from '@wiz/protocol';

/** "4:07". Rounds up, so 0:00 means time is really up. */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const winnerText = (winner: string | null): string => (winner === null ? 'Draw!' : `${winner} wins!`);

/** The heading once a round of a match is over. */
export const roundResultText = (round: number, winner: string | null): string => `${winner ?? 'Nobody'} wins round ${round}`;

export const matchResultText = (winner: string | null): string => (winner === null ? 'The match is a draw!' : `${winner} wins the match!`);

/** Why there were fewer rounds than planned, or nothing if there weren't. */
export const earlyEndText = (played: number, planned: number): string =>
  played < planned ? `Over after ${played} of ${planned} rounds: the lead could no longer be caught.` : '';

/** Who we are waiting for. */
export function waitingText(names: readonly string[]): string {
  if (names.length === 0) return 'The round is about to start.';
  return `Waiting for ${names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`}.`;
}

/** "2v2", "2v2v2", or "4-way duel" when everybody is on their own. */
export const formatName = ({ sides, sideSize }: RoomFormat): string =>
  sideSize === 1 && sides > 2 ? `${sides}-way duel` : Array<number>(sides).fill(sideSize).join('v');

/** "1st", "2nd"... */
export function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

type Score = { readonly playerId: number; readonly kills: number; readonly deaths: number; readonly damage: number };

/** A player's place in the standings (best first), or 0 if not in them. The same score is the same place. */
export function placeOf(standings: readonly Score[], playerId: number): number {
  const me = standings.find((s) => s.playerId === playerId);
  return me ? standings.findIndex((s) => s.kills === me.kills && s.deaths === me.deaths && s.damage === me.damage) + 1 : 0;
}

/** How good a round trip time is to play with. */
export const pingQuality = (ms: number): 'good' | 'fair' | 'poor' => (ms < 80 ? 'good' : ms < 150 ? 'fair' : 'poor');

/** How much of a cooldown is left, 0 (ready) to 100. Never 0 before it is really over. */
export function coolingPct(left: number, total: number): number {
  if (left <= 0) return 0;
  return total <= left ? 100 : Math.max(0.1, Math.round((left / total) * 1000) / 10);
}

/** How strong the red pulse gets at most (opacity), so it never hides the game. */
const HURT_MAX = 0.9;

/** The pulse after losing this share of full health (0..1). Quick hits in a row add up. */
export function hurtBy(level: number, damage: number): number {
  return damage > 0 ? Math.min(HURT_MAX, level + 0.2 + damage * 1.6) : level;
}

/** The pulse this much later. */
export function fadeHurt(level: number, ms: number): number {
  const left = level * Math.exp(-ms / 170);
  return left < 0.01 ? 0 : left;
}

/**
 * What part of the bar is filled (%). Between two sides it grows from the
 * middle, to the right for side 0 and to the left for side 1. Between more
 * there are not enough directions: it grows from the left for everybody.
 */
export function shrineFill(side: number, progress: number, sides: number): { from: number; width: number } {
  if (sides > 2) return { from: 0, width: progress * 100 };
  return { from: side === 1 ? 50 - progress * 50 : 50, width: progress * 50 };
}
