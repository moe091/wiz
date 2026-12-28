import { describe, expect, it } from 'vitest';
import { UPGRADES } from '@wiz/sim';
import { shrineCloseTo } from '../src/core/shrine.js';
import { describeBuild, upgradeLook } from '../src/core/upgrades.js';
import { coolingPct, earlyEndText, fadeHurt, formatClock, formatName, hurtBy, matchResultText, ordinal, pingQuality, placeOf, roundResultText, shrineFill, waitingText, winnerText } from '../src/ui/format.js';

describe('the shrine bar', () => {
  it('grows from the middle between two sides, and from the left between more', () => {
    expect(shrineFill(-1, 0, 2)).toEqual({ from: 50, width: 0 });
    expect(shrineFill(0, 0.4, 2)).toEqual({ from: 50, width: 20 });
    expect(shrineFill(1, 0.4, 2)).toEqual({ from: 30, width: 20 });
    expect(shrineFill(1, 1, 2)).toEqual({ from: 0, width: 50 });
    expect(shrineFill(4, 0.4, 5)).toEqual({ from: 0, width: 40 });
  });

  it('is close to being claimed from half way', () => {
    expect([shrineCloseTo(-1, 0), shrineCloseTo(1, 0.49), shrineCloseTo(1, 0.5), shrineCloseTo(0, 1)]).toEqual([-1, -1, 1, 0]);
  });
});

describe('match UI text', () => {
  it('formats the clock, reaching 0:00 only when time is up', () => {
    expect([300_000, 299_001, 61_000, 9_500, 1, 0, -5].map(formatClock)).toEqual(['5:00', '5:00', '1:01', '0:10', '0:01', '0:00', '0:00']);
  });

  it('says which place you are in, shared when tied', () => {
    expect([1, 2, 3, 4, 11, 12, 13].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th']);
    const row = (playerId: number, kills: number) => ({ playerId, kills, deaths: 0, damage: 0 });
    const rows = [row(4, 3), row(1, 2), row(2, 2), row(7, 0)];
    expect([4, 1, 2, 7, 9].map((id) => placeOf(rows, id))).toEqual([1, 2, 2, 4, 0]);
  });

  it('names the formats of a match', () => {
    expect([[2, 1], [2, 3], [3, 2], [4, 1]].map(([sides, sideSize]) => formatName({ sides: sides!, sideSize: sideSize! }))).toEqual(['1v1', '3v3', '2v2v2', '4-way duel']);
  });

  it('says who won a round and the match', () => {
    expect([roundResultText(2, 'Crimson'), roundResultText(2, null)]).toEqual(['Crimson wins round 2', 'Nobody wins round 2']);
    expect([matchResultText('Azure'), matchResultText(null)]).toEqual(['Azure wins the match!', 'The match is a draw!']);
    expect(earlyEndText(5, 5)).toBe('');
    expect(earlyEndText(4, 5)).toMatch(/after 4 of 5/);
  });

  it('names who we are waiting for', () => {
    expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map((n) => waitingText(n))).toEqual([
      'The round is about to start.', 'Waiting for a.', 'Waiting for a and b.', 'Waiting for a, b and c.',
    ]);
  });

  it('describes a build, and every upgrade there is', () => {
    expect(describeBuild([0, 2, 0])).toBe('Swiftness ×2, Vitality');
    expect(describeBuild([])).toBe('');
    for (const id of UPGRADES.keys()) expect(upgradeLook(id).text).not.toBe('');
  });

  it('rates the ping', () => {
    expect([34, 80, 149, 150].map(pingQuality)).toEqual(['good', 'fair', 'fair', 'poor']);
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

  it('pulses red by how much damage was taken, never fully opaque, and soon stops', () => {
    expect(hurtBy(0, 0)).toBe(0);
    expect(hurtBy(0, 0.1)).toBeGreaterThan(0.2);
    expect(hurtBy(0, 0.4)).toBeGreaterThan(hurtBy(0, 0.1) * 2);
    expect(hurtBy(hurtBy(0, 0.1), 0.1)).toBeGreaterThan(hurtBy(0, 0.1));
    expect(hurtBy(0.8, 1)).toBeLessThan(1);
    expect(fadeHurt(hurtBy(0, 1), 1000)).toBe(0);
  });
});
