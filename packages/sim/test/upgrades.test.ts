import { describe, expect, it } from 'vitest';
import {
  Button, DEFAULT_PLAYER_CONFIG as C, NEUTRAL_INPUT, Simulation, SpellId, UPGRADES, UpgradeId as U, hashConfig, makeConfig, px, readConfig, seconds, statsOf,
  writeConfig, type ProjectileState,
} from '../src/index.js';
import { flatMap, standing } from './fixtures.js';

const cfg = makeConfig();
const stats = (...upgrades: number[]) => statsOf(cfg, { upgrades });

/** Player 0 and 1 standing apart, with these upgrades. */
function duel(first: number[], second: number[]): Simulation {
  const sim = new Simulation(flatMap([], [standing(200), standing(600)]), { config: { player: { spawnProtectTicks: 0 } } });
  sim.addPlayer(0, { upgrades: first });
  sim.addPlayer(1, { upgrades: second });
  return sim;
}

/** Player 0 hits player 1 directly with a fireball: 25 damage. */
function hit(sim: Simulation): void {
  const { x, y, vx, vy } = sim.getPlayer(1)!; // it moves before the ball does
  const ball: ProjectileState = {
    owner: 0, spawnTick: sim.tick, slot: 0, spell: SpellId.Fireball, x: x + vx + px(10), y: y + vy + px(18), vx: 0, vy: 0, age: 0, rewind: 0,
  };
  (sim.state.projectiles as ProjectileState[]).push(ball);
  sim.step();
}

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
    expect(sim.state.players.map((p) => p.dashCooldown)).toEqual([135, 150]);
  });

  it('count small reductions of damage in full over several hits', () => {
    const sim = duel([], [U.Warding]);
    const left = [1, 2, 3, 4].map(() => {
      hit(sim);
      return sim.getPlayer(1)!.hp;
    });
    expect(left).toEqual([76, 52, 28, 5]); // 23.75 a hit
    hit(sim);
    expect(sim.getPlayer(1)!.deaths).toBe(1);
  });

  it('heal for a share of the damage dealt, up to full health', () => {
    const sim = duel([U.Leeching, U.Leeching], []);
    const me = sim.getPlayer(0)! as { hp: number };
    hit(sim);
    expect(me.hp).toBe(100);
    me.hp = 50;
    hit(sim);
    hit(sim);
    expect(sim.getPlayer(0)).toMatchObject({ hp: 55, hpFrac: 0 }); // 2.5 each time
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
    for (let i = 0; i < 5; i++) hit(sim);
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
    expect(readConfig(writeConfig(cfg)).upgrades).toEqual(UPGRADES);
    const other = makeConfig({ upgrades: [[{ stat: 'maxHp', pct: 0, add: 11 }]] });
    expect(readConfig(writeConfig(other))).toEqual(other);
    expect(hashConfig(other)).not.toBe(hashConfig(cfg));
    const data = writeConfig(cfg);
    for (let n = 1; n < data.length; n++) expect(() => readConfig(data.subarray(0, n))).toThrow(RangeError);
  });

  it('refuse nonsense', () => {
    expect(() => duel([99], [])).toThrow(RangeError);
    expect(() => duel(Array<number>(33).fill(0), [])).toThrow(RangeError);
    expect(() => makeConfig({ upgrades: [[{ stat: 'maxHp', pct: -100, add: 0 }]] })).toThrow(RangeError);
    expect(() => makeConfig({ upgrades: [[{ stat: 'width', pct: 5, add: 0 }]] })).toThrow(RangeError);
  });
});
