import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@wiz/sim';
import type { ScoreRow } from '@wiz/protocol';
import { ASSIST_TICKS, Scoreboard, freeForAll } from '../src/index.js';

const ev = (tick: number, type: 'hit' | 'death', player: number, other: number, value = 0): SimEvent => ({ tick, type, player, other, value, x: 0, y: 0 });
const mode = freeForAll();

function board(players: number) {
  const b = new Scoreboard();
  for (let i = 0; i < players; i++) b.add(i);
  const of = (id: number) => b.ranked(mode.compare).find((s) => s.playerId === id)!;
  return { b, of };
}

describe('Scoreboard', () => {
  it('counts damage, kills and deaths, and an assist for whoever else helped recently', () => {
    const { b, of } = board(4);
    b.apply([ev(1, 'hit', 0, 3, 5)]); // too long ago for an assist
    b.apply([ev(2 + ASSIST_TICKS, 'hit', 0, 1, 40), ev(3 + ASSIST_TICKS, 'hit', 0, 2, 55), ev(3 + ASSIST_TICKS, 'death', 0, 2)]);
    expect(of(0)).toEqual({ playerId: 0, kills: 0, deaths: 1, assists: 0, damage: 0 });
    expect(of(1)).toMatchObject({ kills: 0, assists: 1, damage: 40 });
    expect(of(2)).toMatchObject({ kills: 1, assists: 0, damage: 55 });
    expect(of(3)).toMatchObject({ kills: 0, assists: 0, damage: 5 });
    b.apply([ev(5 + ASSIST_TICKS, 'death', 0, 2)]); // help towards the last death doesn't count again
    expect(of(1).assists).toBe(1);
  });

  it('gives nobody credit for an accident or for a player who has left', () => {
    const { b, of } = board(3);
    b.apply([ev(1, 'hit', 0, 1, 50), ev(2, 'death', 0, -1)]);
    expect(of(1)).toMatchObject({ kills: 0, assists: 0, damage: 50 });
    expect(of(0).deaths).toBe(1);
    b.remove(2);
    b.apply([ev(3, 'hit', 0, 2, 50), ev(3, 'death', 0, 2)]);
    expect(b.ranked(mode.compare).map((s) => s.playerId)).toEqual([1, 0]);
  });
});

describe('free-for-all', () => {
  it('ranks by kills, then fewest deaths, then most damage', () => {
    const row = (playerId: number, kills: number, deaths: number, damage: number): ScoreRow => ({ playerId, kills, deaths, assists: 0, damage });
    const rows = [row(0, 1, 0, 900), row(1, 2, 3, 100), row(2, 2, 1, 100), row(3, 2, 1, 200)];
    expect(rows.sort(mode.compare).map((r) => r.playerId)).toEqual([3, 2, 1, 0]);
    expect(mode.compare(row(0, 1, 1, 5), row(1, 1, 1, 5))).toBe(0);
  });
});
