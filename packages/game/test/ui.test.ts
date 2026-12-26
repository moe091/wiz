import { describe, expect, it } from 'vitest';
import { coolingPct, formatClock, winnerText } from '../src/ui/format.js';

describe('match UI text', () => {
  it('formats the clock, reaching 0:00 only when time is up', () => {
    expect([300_000, 299_001, 61_000, 9_500, 1, 0, -5].map(formatClock)).toEqual(['5:00', '5:00', '1:01', '0:10', '0:01', '0:00', '0:00']);
  });

  it('announces the winner or a draw', () => {
    expect(winnerText('moe')).toBe('moe wins!');
    expect(winnerText(null)).toBe('Draw!');
  });

  it('shows a cooldown as over only when it is', () => {
    expect([150, 75, 0, -1].map((left) => coolingPct(left, 150))).toEqual([100, 50, 0, 0]);
    expect(coolingPct(1, 100_000)).toBeGreaterThan(0);
    expect(coolingPct(200, 150)).toBe(100); // the cooldown was just shortened (tuning)
  });
});
