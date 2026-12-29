import { describe, expect, it } from 'vitest';
import {
  AIM_STEPS, ARCANE_LASER as DEF, Button, DEFAULT_LOADOUT, NEUTRAL_INPUT, SUBPX, Simulation, SPELLS, SpellId, TURN_STEPS, UPGRADES, makeConfig, px, rect,
  type MapDef, type PlayerState, type SimEvent,
} from '../src/index.js';
import { FLOOR_Y, flatMap, standing } from './fixtures.js';

const HOLD = Button.Cast2, IN = DEF.pulseTicks, FLOOR = FLOOR_Y / SUBPX;
const degrees = (n: number): number => (Math.round((n / 360) * AIM_STEPS) + AIM_STEPS) % AIM_STEPS;

/** Player 0 stands at x = 400, the others where told. */
function setup(others: number[] = [], extra: MapDef['solids'] = [], sides?: number[]): Simulation {
  const sim = new Simulation(flatMap(extra, [400, ...others].map((x) => standing(x))), { config: { player: { spawnProtectTicks: 0, maxHp: 1000 }, loadout: [SpellId.Fireball, SpellId.ArcaneLaser] } });
  [400, ...others].forEach((_, id) => sim.addPlayer(id, sides ? { side: sides[id]! } : {}));
  sim.step();
  return sim;
}
/** @param aim degrees; 0 is to the right, 90 down */
function hold(sim: Simulation, aim: number, ticks: number, buttons: number = HOLD): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.setInput(0, { ...NEUTRAL_INPUT, buttons, aim: degrees(aim) });
    out.push(...sim.step());
  }
  return out;
}
const hits = (events: SimEvent[]) => events.filter((e) => e.type === 'hit');
const beam = (sim: Simulation) => sim.state.fields[0]!;
/** Degrees, -180..180. */
const angle = (sim: Simulation): number => ((beam(sim).angle / TURN_STEPS / AIM_STEPS) * 360 + 540) % 360 - 180;

describe('Arcane Laser', () => {
  it('is kept, but not in the game: nobody starts with it and nothing gives it', () => {
    expect(DEFAULT_LOADOUT).not.toContain(SpellId.ArcaneLaser);
    expect(UPGRADES.flatMap((u) => u.effects.gives ?? [])).not.toContain(SpellId.ArcaneLaser);
  });

  it('hurts everybody along it every 0.2 s, 4 to 7 and 99 in all, for 3 s and without a blast', () => {
    const sim = setup([700, 1300]), events = hits(hold(sim, 0, DEF.channelTicks + 60));
    for (const id of [1, 2]) {
      const mine = events.filter((e) => e.player === id).map((e) => e.value);
      expect(mine).toEqual([4, 5, 6, ...Array<number>(12).fill(7)]);
      expect(mine.reduce((a, b) => a + b)).toBe(99);
    }
    expect(sim.state.fields).toEqual([]);
  });

  it('reaches 1000 px and is 30 px thick', () => {
    const at = (x: number, y: number): boolean => {
      const sim = setup([1200]);
      hold(sim, 0, IN);
      const f = beam(sim);
      Object.assign(sim.getPlayer(1)!, { x: f.x + px(x), y: f.y + px(y), vx: 0, vy: 0 });
      return hits(hold(sim, 0, 1)).length > 0;
    };
    expect([at(990, 0), at(1010, 0)]).toEqual([true, false]);
    expect([at(300, -36 - 13), at(300, -36 - 17)]).toEqual([true, false]); // half of it above its middle
  });

  it('stops at walls, with whoever is behind them safe, but goes through ledges', () => {
    const wall = rect(px(600), FLOOR_Y - px(200), px(10), px(200)), ledge = rect(px(600), FLOOR_Y - px(200), px(10), px(200), { oneWay: true });
    const sim = setup([560, 640], [wall]);
    expect(new Set(hits(hold(sim, 0, 60)).map((e) => e.player))).toEqual(new Set([1]));
    const end = (beam(sim).x + beam(sim).length) / SUBPX;
    expect(end).toBeGreaterThan(590); // half of its core short of it
    expect(end).toBeLessThanOrEqual(600);
    const open = setup([560, 640], [ledge]);
    expect(new Set(hits(hold(open, 0, 60)).map((e) => e.player))).toEqual(new Set([1, 2]));
    const down = setup();
    hold(down, 60, 30);
    expect((beam(down).y + (beam(down).length * Math.sin(Math.PI / 3))) / SUBPX).toBeGreaterThan(FLOOR - 12);
    expect((beam(down).y + (beam(down).length * Math.sin(Math.PI / 3))) / SUBPX).toBeLessThanOrEqual(FLOOR);
  });

  it('works right up against a wall', () => {
    const sim = setup([], [rect(px(420), FLOOR_Y - px(200), px(50), px(200))]);
    expect(() => hold(sim, 0, 60)).not.toThrow();
    expect(beam(sim).length).toBeLessThan(px(10));
  });

  it('follows the aim at 75 degrees a second, after a tenth of a second to get going, and stops on it without swinging past', () => {
    const sim = setup();
    hold(sim, 0, 1);
    expect(angle(sim)).toBe(0); // begins where it is aimed
    const seen: number[] = [];
    for (let i = 0; i < 80; i++) {
      hold(sim, -60, 1);
      seen.push(angle(sim));
    }
    expect(-seen[5]!).toBeLessThan(6 * 1.25 * 0.7); // not at full speed at once
    expect(seen[19]! - seen[20]!).toBeCloseTo(1.25, 1);
    expect(Math.min(...seen)).toBeGreaterThan(-60.2);
    expect(seen.at(-1)).toBeCloseTo(-60, 0);
    const there = seen.findIndex((a) => a < -59.5);
    expect(there).toBeLessThan(60); // 0.8 s at full speed: little is lost to its weight
  });

  it('turns the short way round, also across straight left', () => {
    const sim = setup();
    hold(sim, 170, 1);
    hold(sim, -170, 30);
    expect(Math.abs(angle(sim))).toBeGreaterThan(169);
    expect(angle(sim)).toBeCloseTo(-170, 0);
  });

  it('cannot be flicked onto somebody: they are only hit once it gets there', () => {
    const sim = setup([800]);
    hold(sim, -60, 1);
    expect(hits(hold(sim, 0, 36))).toEqual([]);
    expect(hits(hold(sim, 0, 36)).length).toBeGreaterThan(0);
  });

  it('stays with its caster, who falls', () => {
    const sim = setup(), p = sim.getPlayer(0) as PlayerState;
    p.y -= px(300);
    hold(sim, 0, 1);
    const from = beam(sim).y;
    hold(sim, 0, 20);
    expect(beam(sim).y).toBeGreaterThan(from + px(20));
    expect(beam(sim).y).toBe(sim.getPlayer(0)!.y + px(12));
  });

  it('leaves allies alone and ends by moving, without a blast', () => {
    expect(hits(hold(setup([700], [], [0, 0]), 0, 60))).toEqual([]);
    const sim = setup([700]);
    hold(sim, 0, 100);
    expect(hits(hold(sim, 0, 40, HOLD | Button.Right))).toEqual([]);
    expect(sim.state.fields).toEqual([]);
    hold(sim, 0, 100, 0);
    hold(sim, 0, 100);
    expect(hits(hold(sim, 0, 40, 0))).toEqual([]); // nor by letting go
  });

  it('survives a snapshot in mid-turn', () => {
    const sim = setup([700]), copy = setup([700]);
    hold(sim, 0, 20);
    hold(sim, -40, 9);
    copy.restore(sim.snapshot());
    for (const s of [sim, copy]) hold(s, 30, 60);
    expect(copy.hash()).toBe(sim.hash());
  });

  it('has to be able to turn', () => {
    for (const o of [{ turnSpeed: 0 }, { turnAccel: 0 }, { fieldLength: 0 }]) {
      expect(() => makeConfig({ spells: SPELLS.map((s, i) => (i === SpellId.ArcaneLaser ? { ...s, ...o } : s)) })).toThrow(RangeError);
    }
  });
});
