/** "4:07". Rounds up, so 0:00 means time is really up. */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const winnerText = (winner: string | null): string => (winner === null ? 'Draw!' : `${winner} wins!`);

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
