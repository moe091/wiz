/** "4:07". Rounds up, so 0:00 means time is really up. */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const winnerText = (winner: string | null): string => (winner === null ? 'Draw!' : `${winner} wins!`);

/** How much of a cooldown is left, 0 (ready) to 100. Never 0 before it is really over. */
export function coolingPct(left: number, total: number): number {
  if (left <= 0) return 0;
  return total <= left ? 100 : Math.max(0.1, Math.round((left / total) * 1000) / 10);
}
