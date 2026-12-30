import { describe, expect, it } from 'vitest';
import {
  Button, DEFAULT_PLAYER_CONFIG as C, MAX_BUILD, NEUTRAL_INPUT, Simulation, SpellId, StatusId, UPGRADES, UpgradeId as U, addToBuild, canTake, hashConfig, makeConfig, px, readConfig, seconds, statsOf,
  writeConfig, type ProjectileState, type StatusGrant,
} from '../src/index.js';
import { flatMap, standing } from './fixtures.js';

const cfg = makeConfig();
const stats = (...upgrades: number[]) => statsOf(cfg, { upgrades, statuses: [] });

/** Player 0 and 1 standing apart, with these upgrades. */
function duel(first: number[], second: number[]): Simulation {
  const sim = new Simulation(flatMap([], [standing(200), standing(600)]), { config: { player: { spawnProtectTicks: 0 } } });
  sim.addPlayer(0, { upgrades: first });
  sim.addPlayer(1, { upgrades: second });
  return sim;
}

/** Player 0 hits player 1 directly with a fireball: 25 damage. */
function hit(sim: Simulation, spell: SpellId = SpellId.Fireball): void {
  const { x, y, vx, vy } = sim.getPlayer(1)!; // it moves before the ball does
  const ball: ProjectileState = {
    owner: 0, spawnTick: sim.tick, slot: 0, shot: 0, spell, x: x + vx + px(10), y: y + vy + px(18), vx: 0, vy: 0, age: 0, rewind: 0, charged: 0, hits: [],
  };
  (sim.state.projectiles as ProjectileState[]).push(ball);
  sim.step();
}

describe('builds', () => {
  it('hold one item per slot: a new one replaces the old', () => {
    expect(addToBuild([U.CommonBoots, U.Vitality], U.RareAmulet)).toEqual([U.CommonBoots, U.Vitality, U.RareAmulet]);
    const build = addToBuild([U.CommonBoots, U.Vitality], U.EpicBoots);
    expect(build).toEqual([U.Vitality, U.EpicBoots]);
    expect(stats(...build).maxRunSpeed).toBe(Math.floor((C.maxRunSpeed * 120) / 100));
  });

  it('take nothing that is no use: the same, or less rare in the same place', () => {
    const can = (...build: number[]) => [U.CommonAmulet, U.RareAmulet, U.EpicAmulet, U.WizardsAmulet].map((id) => canTake(build, id));
    expect(can()).toEqual([true, true, true, true]);
    expect(can(U.RareAmulet)).toEqual([false, false, true, true]);
    expect(can(U.EpicAmulet)).toEqual([false, false, false, true]); // a matter of taste
    expect(can(U.WizardsAmulet)).toEqual([false, false, true, false]);
    expect(canTake([], 999)).toBe(false);
  });

  it('stack the plain ones until full, and can swap items even then', () => {
    const full = [U.CommonBoots, ...Array<number>(MAX_BUILD - 1).fill(U.Vitality)];
    expect(canTake(full.slice(1), U.Vitality)).toBe(true);
    expect([canTake(full, U.Vitality), canTake(full, U.VampiricCloak), canTake(full, U.EpicBoots)]).toEqual([false, false, true]);
    expect(() => duel(addToBuild(full, U.EpicBoots) as number[], [])).not.toThrow();
  });

  it('put every item in a slot', () => {
    for (const { kind, group } of UPGRADES) if (kind === 'item') expect(['shoes', 'armor', 'staff', 'cloak', 'amulet']).toContain(group);
  });

  it('hold one rank of a talent, and one that has no ranks only once', () => {
    expect(addToBuild([U.Revenge1], U.Revenge3)).toEqual([U.Revenge3]);
    expect([canTake([U.Revenge2], U.Revenge1), canTake([U.Revenge2], U.Revenge3), canTake([U.DeepFreeze], U.DeepFreeze)]).toEqual([false, true, false]);
  });
});

describe('upgrades', () => {
  it('change the stats they are about, and nothing else', () => {
    expect(stats()).toBe(cfg.player);
    expect(stats(U.Vitality)).toEqual({ ...cfg.player, maxHp: 110 });
    expect(stats(U.Clarity).manaRegenPerTick).toBe(105);
    expect(stats(U.Renewal).hpRegenPerTick).toBe(100);
  });

  it('stack: amounts add up, percentages compound', () => {
    expect(stats(U.Vitality, U.Vitality, U.Leeching, U.Leeching)).toMatchObject({ maxHp: 120, lifestealPct: 10 });
    expect(stats(U.Quickstep, U.Quickstep).dashCooldownTicks).toBe(Math.floor(Math.floor(C.dashCooldownTicks * 0.9) * 0.9));
    const all = stats(...Array<number>(10).fill(U.Quickstep)); // every pick of a match
    expect(all.dashCooldownTicks).toBeGreaterThan(seconds(0.5));
  });

  it('are each player\'s own', () => {
    const sim = duel([U.Swiftness, U.Swiftness, U.Vitality], []);
    for (const id of [0, 1]) sim.setInput(id, { ...NEUTRAL_INPUT, buttons: Button.Right });
    for (let i = 0; i < 30; i++) sim.step();
    expect(sim.getPlayer(0)).toMatchObject({ hp: 110, vx: stats(U.Swiftness, U.Swiftness).maxRunSpeed });
    expect(sim.getPlayer(1)).toMatchObject({ hp: 100, vx: C.maxRunSpeed });
  });

  it('shorten the dash cooldown', () => {
    const sim = duel([U.Quickstep], []);
    for (const id of [0, 1]) sim.setInput(id, { ...NEUTRAL_INPUT, buttons: Button.Dash });
    sim.step();
    expect(sim.state.players.map((p) => p.dashCooldown)).toEqual([189, 210]);
  });

  it('count small reductions of damage in full over several hits', () => {
    const sim = duel([], [U.Warding]);
    const left = [1, 2, 3, 4].map(() => {
      hit(sim, SpellId.Icicles);
      return sim.getPlayer(1)!.hp;
    });
    expect(left).toEqual([90, 81, 71, 62]); // 9.5 a hit
    for (let i = 0; i < 4; i++) hit(sim);
    expect(sim.getPlayer(1)!.deaths).toBe(1);
  });

  it('heal for a share of the damage dealt, up to full health', () => {
    const sim = duel([U.Leeching, U.Leeching], []);
    const me = sim.getPlayer(0)! as { hp: number };
    hit(sim);
    expect(me.hp).toBe(100);
    me.hp = 50;
    hit(sim);
    hit(sim, SpellId.Icicles);
    hit(sim, SpellId.Icicles);
    expect(sim.getPlayer(0)).toMatchObject({ hp: 54, hpFrac: 0 }); // 2, 1 and 1
  });

  it('regenerate health, but not for the dead', () => {
    const sim = duel([U.Renewal], [U.Renewal]);
    (sim.getPlayer(0) as { hp: number }).hp = 50;
    for (let i = 0; i < seconds(3); i++) sim.step();
    expect(sim.getPlayer(0)!.hp).toBe(53);
    for (let i = 0; i < 5; i++) hit(sim);
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.getPlayer(1)).toMatchObject({ hp: 0, hpFrac: 0 });
  });

  it('come back after death with the health they give', () => {
    const sim = duel([], [U.Vitality]);
    for (let i = 0; i < 6; i++) hit(sim);
    for (let i = 0; i < C.respawnTicks + 1; i++) sim.step();
    expect(sim.getPlayer(1)).toMatchObject({ deaths: 1, hp: 110 });
  });

  it('survive a snapshot and go on identically', () => {
    const sim = duel([U.Renewal, U.Swiftness], [U.Warding]), copy = duel([], []);
    hit(sim);
    copy.restore(sim.snapshot());
    expect(copy.state).toEqual(sim.state);
    for (let i = 0; i < 100; i++) {
      sim.step();
      copy.step();
    }
    expect(copy.hash()).toBe(sim.hash());
  });

  it('cut-off snapshots are refused', () => {
    const data = duel([U.Renewal, U.Swiftness], [U.Warding]).snapshot(), sim = duel([], []);
    for (let n = 0; n < data.length; n++) expect(() => sim.restore(data.subarray(0, n))).toThrow(RangeError);
  });

  it('travel with the config', () => {
    expect(readConfig(writeConfig(cfg)).upgrades).toEqual(UPGRADES.map((u) => u.effects));
    const other = makeConfig({ upgrades: [{ stats: [{ stat: 'maxHp', pct: 0, add: 11 }], spells: [], whenHurt: [{ status: StatusId.Fleeing, ticks: 5, power: 6 }], gives: [] }] });
    expect(readConfig(writeConfig(other))).toEqual(other);
    expect(hashConfig(other)).not.toBe(hashConfig(cfg));
    const data = writeConfig(cfg);
    for (let n = 1; n < data.length; n++) expect(() => readConfig(data.subarray(0, n))).toThrow(RangeError);
  });

  it('refuse nonsense', () => {
    expect(() => duel([99], [])).toThrow(RangeError);
    expect(() => duel(Array<number>(33).fill(0), [])).toThrow(RangeError);
    expect(() => makeConfig({ upgrades: [{ stats: [{ stat: 'maxHp', pct: -100, add: 0 }], spells: [], whenHurt: [], gives: [] }] })).toThrow(RangeError);
    expect(() => makeConfig({ upgrades: [{ stats: [{ stat: 'width', pct: 5, add: 0 }], spells: [], whenHurt: [], gives: [] }] })).toThrow(RangeError);
    for (const bad of [{ status: 99 }, { ticks: 0 }, { power: 0 }, { power: 91 }]) {
      const grant = { status: StatusId.Fleeing, ticks: 5, power: 6, ...bad } as StatusGrant;
      expect(() => makeConfig({ upgrades: [{ stats: [], spells: [], whenHurt: [grant], gives: [] }] })).toThrow(RangeError);
    }
  });
});
