import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@wiz/sim';
import type { ScoreRow } from '@wiz/protocol';
import { triad } from '@wiz/maps';
import { ASSIST_TICKS, Round, Scoreboard, freeForAll, shrineBattle } from '../src/index.js';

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
    expect(of(0)).toEqual({ playerId: 0, kills: 0, deaths: 1, assists: 0, damage: 0, shrines: 0 });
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

describe('shrine battle', () => {
  it('gives a side 50 points for a shrine, and credit to those who were there', () => {
    const round = new Round({ number: 1, level: triad, mode: shrineBattle(), seed: 1 });
    for (const [id, side] of [[0, 0], [1, 0], [2, 1]] as const) round.addPlayer(id, { side, upgrades: [] });
    const { sim } = round, { area } = sim.state.shrine!, at = triad.def.shrines![area]!;
    const hold = (): void => void Object.assign(sim.getPlayer(0)!, { x: at.x + (at.w >> 1), y: at.y + (at.h >> 1), vx: 0, vy: 0 });
    for (let i = 0; i < 25 * 60 + 30 * 60; i++) {
      hold(); // alone in it from the moment it opens
      round.step();
    }
    expect(sim.state.shrine).toMatchObject({ claims: 1, lastSide: 0 });
    expect(round.sides()).toMatchObject([{ side: 0, points: 50 }, { side: 1, points: 0 }]);
    expect(round.ranked().map((r) => [r.playerId, r.shrines])).toEqual([[0, 1], [1, 0], [2, 0]]);
  });

  it('asks for less from players on their own', () => {
    const teams = shrineBattle(), solo = teams.forSideSize!(1), shrine = { shrines: 1, kills: 0, damage: 0 };
    expect([teams.pointsToWin, teams.teamPoints!(shrine), solo.pointsToWin, solo.teamPoints!(shrine)]).toEqual([200, 50, 80, 30]);
    expect(teams.forSideSize!(2).pointsToWin).toBe(200);
    expect(shrineBattle({ pointsToWin: 60 }).forSideSize!(1).pointsToWin).toBe(60);
  });

  it('goes on until a side has enough points, however long that takes', () => {
    const round = new Round({ number: 1, level: triad, mode: shrineBattle({ pointsToWin: 60 }), seed: 1 });
    for (const id of [0, 1]) round.addPlayer(id, { side: id, upgrades: [] });
    for (let i = 0; i < 20 * 60 * 60; i++) round.sim.step();
    expect(round.over).toBe(false);
    round.scoreboard.apply([{ ...ev(1, 'hit', 0, 1), type: 'shrineClaim', player: -1, other: 1 }, ev(1, 'death', 0, 1)]);
    expect([round.sides()[0], round.over]).toEqual([{ side: 1, points: 55 }, false]);
    round.scoreboard.apply([ev(2, 'death', 0, 1)]);
    expect([round.winner().side, round.over]).toEqual([1, true]);
  });

  it('breaks ties by shrines before kills, and free-for-all has no shrines', () => {
    const row = (playerId: number, kills: number, shrines: number): ScoreRow => ({ playerId, kills, deaths: 0, assists: 0, damage: 0, shrines });
    expect([row(0, 9, 0), row(1, 0, 1)].sort(shrineBattle().compare)[0]!.playerId).toBe(1);
    expect(new Round({ number: 1, level: triad, mode, seed: 1 }).sim.state.shrine).toBeNull();
  });
});

describe('free-for-all', () => {
  it('ranks by kills, then fewest deaths, then most damage', () => {
    const row = (playerId: number, kills: number, deaths: number, damage: number): ScoreRow => ({ playerId, kills, deaths, assists: 0, damage, shrines: 0 });
    const rows = [row(0, 1, 0, 900), row(1, 2, 3, 100), row(2, 2, 1, 100), row(3, 2, 1, 200)];
    expect(rows.sort(mode.compare).map((r) => r.playerId)).toEqual([3, 2, 1, 0]);
    expect(mode.compare(row(0, 1, 1, 5), row(1, 1, 1, 5))).toBe(0);
  });
});
