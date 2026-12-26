/** "4:07". Rounds up, so 0:00 means time is really up. */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const winnerText = (winner: string | null): string => (winner === null ? 'Draw!' : `${winner} wins!`);
