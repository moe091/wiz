import { describe, expect, it } from 'vitest';
import {
  Button, DEFAULT_PLAYER_CONFIG as C, NEUTRAL_INPUT, Simulation, SpellId, StatusId, UpgradeId as U, giveStatus, idiv, makeConfig, px, seconds, statsOf, statusOf,
  type PlayerState, type ProjectileState, type StatusGrant,
} from '../src/index.js';
import { flatMap, standing } from './fixtures.js';

/** Player 0 and 1 standing apart, with these upgrades. */
function duel(first: number[] = [], second: number[] = []): Simulation {
  const sim = new Simulation(flatMap([], [standing(200), standing(600)]), { config: { player: { spawnProtectTicks: 0 } } });
  sim.addPlayer(0, { upgrades: first });
  sim.addPlayer(1, { upgrades: second });
  return sim;
}

/** `by` hits the other player directly. */
function hit(sim: Simulation, by = 0, spell: number = SpellId.Fireball): void {
  const { x, y, vx, vy } = sim.getPlayer(1 - by)!; // it moves before the projectile does
  const q: ProjectileState = { owner: by, spawnTick: sim.tick, slot: 0, shot: 0, spell, x: x + vx + px(10), y: y + vy + px(18), vx: 0, vy: 0, age: 0, rewind: 0, charged: 0, hits: [] };
  (sim.state.projectiles as ProjectileState[]).push(q);
  sim.step();
}

const steps = (sim: Simulation, n: number): void => void Array.from({ length: n }, () => sim.step());
const has = (sim: Simulation, id: number, status: StatusId): number | undefined => statusOf(sim.getPlayer(id)!, status)?.power;
/** Ticks that a status will still count for. */
const left = (sim: Simulation, id: number, status: StatusId): number => (statusOf(sim.getPlayer(id)!, status)?.until ?? 0) - sim.tick;

describe('statuses', () => {
  const player = (): PlayerState => ({ upgrades: [], statuses: [] }) as unknown as PlayerState;
  const frozen = (power: number, ticks: number): StatusGrant => ({ status: StatusId.Frozen, power, ticks });

  it('never add up: the stronger one counts, and an equal one starts over', () => {
    const p = player();
    giveStatus(p, frozen(30, 100), 0);
    giveStatus(p, frozen(30, 100), 50);
    expect(p.statuses).toEqual([{ id: StatusId.Frozen, power: 30, until: 150 }]);
    giveStatus(p, frozen(50, 20), 60);
    expect(p.statuses).toEqual([{ id: StatusId.Frozen, power: 50, until: 80 }]);
    giveStatus(p, frozen(30, 100), 61);
    giveStatus(p, frozen(50, 5), 61);
    expect(p.statuses).toEqual([{ id: StatusId.Frozen, power: 50, until: 80 }]);
  });

  it('change stats on top of upgrades, several at once', () => {
    const cfg = makeConfig(), statuses = [{ id: StatusId.Frozen, power: 30, until: 9 }, { id: StatusId.Fleeing, power: 35, until: 9 }];
    const stats = statsOf(cfg, { upgrades: [U.EpicBoots, U.VampiricCloak], statuses });
    const boots = idiv(C.maxRunSpeed * 120, 100);
    expect(stats.maxRunSpeed).toBe(idiv(idiv(boots * 70, 100) * 135, 100));
    expect(stats).toMatchObject({ dashSpeed: idiv(C.dashSpeed * 70, 100), jumpSpeed: C.jumpSpeed, lifestealPct: 10 });
    expect(statsOf(cfg, { upgrades: [U.EpicBoots], statuses: [] }).maxRunSpeed).toBe(boots); // and it's over when it's over
  });

  it('end with death', () => {
    const sim = duel([], [U.Revenge1]);
    for (let i = 0; i < 4; i++) hit(sim);
    expect(has(sim, 1, StatusId.Vengeful)).toBe(20);
    hit(sim);
    expect(sim.getPlayer(1)).toMatchObject({ deaths: 1, statuses: [] });
  });

  it('survive a snapshot and go on identically; nonsense is refused', () => {
    const sim = duel([U.DeepFreeze], [U.Revenge2, U.EscapistBoots]), copy = duel();
    hit(sim, 0, SpellId.Icicles);
    expect(sim.getPlayer(1)!.statuses).toHaveLength(3);
    const data = sim.snapshot(), frost = statusOf(sim.getPlayer(1)!, StatusId.Frozen)!;
    copy.restore(data);
    expect(copy.state).toEqual(sim.state);
    for (let i = 0; i < 300; i++) {
      for (const s of [sim, copy]) {
        s.setInput(1, { ...NEUTRAL_INPUT, buttons: Button.Right });
        s.step();
      }
    }
    expect(copy.hash()).toBe(sim.hash());
    for (let n = 0; n < data.length; n++) expect(() => copy.restore(data.subarray(0, n))).toThrow(RangeError);
    const at = data.findIndex((v, i) => v === frost.id && data[i + 1] === frost.until && data[i + 2] === frost.power);
    expect(at).toBeGreaterThan(0);
    data[at] = 99;
    expect(() => copy.restore(data)).toThrow(RangeError);
  });
});

describe('Revenge', () => {
  it('heals for a share of the damage dealt, for a while after being hurt', () => {
    const sim = duel([U.Revenge1, U.VampiricCloak]);
    const me = sim.getPlayer(0)! as { hp: number };
    me.hp = 50;
    hit(sim);
    expect(sim.getPlayer(0)).toMatchObject({ hp: 52, hpFrac: 0 }); // the cloak alone: 10% of 20
    hit(sim, 1);
    expect(left(sim, 0, StatusId.Vengeful)).toBe(seconds(3));
    me.hp = 50;
    hit(sim);
    expect(sim.getPlayer(0)).toMatchObject({ hp: 56, hpFrac: 0 }); // 30% of 20
    steps(sim, seconds(3) - 2);
    expect(has(sim, 0, StatusId.Vengeful)).toBe(20);
    steps(sim, 1);
    expect(sim.getPlayer(0)!.statuses).toEqual([]);
  });

  it('starts over with every hit, and never from a hit that does nothing', () => {
    const sim = duel([U.Revenge3]);
    hit(sim, 1);
    steps(sim, 100);
    hit(sim, 1);
    expect(left(sim, 0, StatusId.Vengeful)).toBe(seconds(4));
    steps(sim, 300);
    (sim.getPlayer(0) as { spawnProtect: number }).spawnProtect = 5;
    hit(sim, 1);
    expect(sim.getPlayer(0)!.statuses).toEqual([]);
  });
});

describe('Escapist Boots', () => {
  it('make their wearer faster for a while after being hurt', () => {
    const sim = duel([U.EscapistBoots]);
    const run = (n: number): number => {
      sim.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Left });
      steps(sim, n);
      return -sim.getPlayer(0)!.vx;
    };
    hit(sim, 1);
    (sim.getPlayer(0) as { x: number }).x = px(700); // room to run
    expect(run(60)).toBe(idiv(C.maxRunSpeed * 135, 100));
    (sim.getPlayer(0) as { x: number }).x = px(700);
    expect(run(seconds(2.5) - 30)).toBe(C.maxRunSpeed);
  });
});

describe('Deep Freeze', () => {
  it('makes whom its owner freezes slower, and for longer', () => {
    const plain = duel(), deep = duel([U.DeepFreeze]);
    for (const sim of [plain, deep]) hit(sim, 0, SpellId.Icicles);
    expect([has(plain, 1, StatusId.Frozen), left(plain, 1, StatusId.Frozen)]).toEqual([30, seconds(2.5)]);
    expect([has(deep, 1, StatusId.Frozen), left(deep, 1, StatusId.Frozen)]).toEqual([50, seconds(3)]);
    hit(deep, 1, SpellId.Icicles);
    expect(has(deep, 0, StatusId.Frozen)).toBe(30); // only its owner's
  });
});
