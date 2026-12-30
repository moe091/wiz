import { describe, expect, it } from 'vitest';
import {
  AIM_STEPS, Button, DEFAULT_PLAYER_CONFIG as C, FIREBALL, ICICLES, NEUTRAL_INPUT, SPELLS, SUBPX, Simulation, SpellId, StatusId, UPGRADES, UpgradeId as U, canTake, idiv, makeConfig,
  projectileKey, px, readConfig, shotId, shotTick, spellOf, statusOf, writeConfig, type ProjectileState, type SpellChange,
} from '../src/index.js';
import { flatMap, standing } from './fixtures.js';

const cfg = makeConfig();
const AIM = { right: 0, down: AIM_STEPS / 4, up: (AIM_STEPS * 3) / 4 };

function duel(upgrades: number[] = [], x = 600): Simulation {
  const sim = new Simulation(flatMap([], [standing(200), standing(x)]), { config: { player: { spawnProtectTicks: 0 } } });
  sim.addPlayer(0, { upgrades });
  sim.addPlayer(1);
  return sim;
}

const throwAt = (sim: Simulation, aim: number): void => {
  sim.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Cast1, aim });
  sim.step();
  sim.setInput(0, NEUTRAL_INPUT);
};

/** Player 0 hits player 1 directly. */
function hit(sim: Simulation, spell: number, shot = 0): void {
  const { x, y, vx, vy } = sim.getPlayer(1)!;
  const q: ProjectileState = { owner: 0, spawnTick: sim.tick, slot: 0, shot, spell, x: x + vx + px(10), y: y + vy + px(18), vx: 0, vy: 0, age: 0, rewind: 0, charged: 0, hits: [] };
  (sim.state.projectiles as ProjectileState[]).push(q);
}

describe('spell upgrades', () => {
  it('change the spell for their owner only', () => {
    expect(spellOf(cfg, { upgrades: [] }, SpellId.Fireball)).toBe(cfg.spells[SpellId.Fireball]);
    expect(spellOf(cfg, undefined, SpellId.Fireball)).toBe(cfg.spells[SpellId.Fireball]);
    expect(spellOf(cfg, { upgrades: [U.Hail] }, SpellId.Icicles)).toEqual({ ...ICICLES, drawSpreadTicks: 0 });
    expect(spellOf(cfg, { upgrades: [U.Hail] }, SpellId.Fireball)).toEqual(FIREBALL);
    expect(spellOf(cfg, { upgrades: [U.Hail] }, 99)).toBeUndefined();
  });

  it('are about a spell their owner has, and can be had once', () => {
    for (const u of UPGRADES) expect(u.kind === 'spellUpgrade').toBe(u.spell !== null);
    for (const id of [U.Hail, U.Shatter, U.SplitFire]) expect([canTake([U.Icicles], id), canTake([U.Icicles, id], id)]).toEqual([true, false]);
    // Those about freezing are of no use without icicles.
    expect([U.Hail, U.Shatter, U.DeepFreeze, U.SplitFire].map((id) => canTake([], id))).toEqual([false, false, false, true]);
    const other = UPGRADES.map((u, i) => (i === U.Hail ? { ...u, spell: 7 as SpellId } : u));
    expect(canTake([U.Icicles], U.Hail, other)).toBe(false);
  });

  it('travel with the config, and can\'t make a spell the sim could not run', () => {
    expect(readConfig(writeConfig(cfg))).toEqual(cfg);
    const with_ = (c: Partial<SpellChange>) => () => makeConfig({ upgrades: [{ stats: [], spells: [{ spell: SpellId.Fireball, stat: 'size', pct: 0, add: 1, ...c }], whenHurt: [], gives: [] }] });
    expect(with_({})).not.toThrow();
    expect(with_({ spell: 31 })).not.toThrow(); // no such spell: does nothing
    for (const bad of [{ pct: -100, add: 0 }, { stat: 'count' as const, add: 40 }, { stat: 'kind' as const }, { pct: -101 }, { spell: -1 }]) expect(with_(bad)).toThrow(RangeError);
    // Upgrades nobody can combine badly: the real ones, all at once.
    const all = UPGRADES.map((_, i) => i);
    expect(() => makeConfig({ spells: SPELLS.map((_, i) => spellOf(cfg, { upgrades: all }, i)!) })).not.toThrow();
  });

  it('go with their owner, like everything they cast', () => {
    const sim = duel([U.SplitFire]);
    throwAt(sim, AIM.up);
    sim.removePlayer(0);
    expect(sim.state.projectiles).toEqual([]);
  });
});

describe('projectiles of the same cast', () => {
  it('have an identity of their own, which says when they appeared', () => {
    const all = [0, 1, 4].flatMap((slot) => [0, 1, 31].flatMap((shot) => [5000, 5001].map((spawnTick) => ({ owner: 3, spawnTick, slot, shot }))));
    expect(new Set(all.map(projectileKey)).size).toBe(all.length);
    for (const q of all) expect(shotTick(shotId(q))).toBe(q.spawnTick);
  });
});

describe('Hail', () => {
  it('lets all icicles fall at once, along the line', () => {
    const sim = duel([U.Icicles, U.Hail]);
    for (let i = 0; i <= 20; i++) {
      sim.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Cast3, pointX: 300 + i * 10, pointY: 200 });
      sim.step();
    }
    sim.setInput(0, NEUTRAL_INPUT);
    sim.step();
    expect(sim.state.projectiles.map((q) => q.shot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(sim.state.projectiles.map((q) => q.spawnTick)).size).toBe(1);
    const xs = sim.state.projectiles.map((q) => Math.round(q.x / SUBPX));
    expect([xs[0], xs[9]]).toEqual([300, 500]);
    for (let i = 0; i < 9; i++) sim.step();
    expect(sim.state.strokes).toHaveLength(1); // still to be seen, but nothing more comes of it
    sim.step();
    expect(sim.state.strokes).toHaveLength(0);
    expect(sim.state.projectiles).toHaveLength(10);
  });
});

describe('Split Fire', () => {
  it('throws three small balls in a fan around the aim, for the price of one', () => {
    const sim = duel([U.SplitFire], 1500);
    throwAt(sim, AIM.right);
    expect(sim.getPlayer(0)).toMatchObject({ mana: C.maxMana - FIREBALL.manaCost, cooldown0: FIREBALL.cooldownTicks });
    const angles = sim.state.projectiles.map((q) => (Math.atan2(q.vy, q.vx) * 180) / Math.PI);
    expect(angles).toHaveLength(3);
    [-8, 0, 8].forEach((a, i) => expect(Math.abs(angles[i]! - a)).toBeLessThan(0.6)); // the first tick's gravity included
    expect(spellOf(cfg, { upgrades: [U.SplitFire] }, SpellId.Fireball)).toMatchObject({ size: FIREBALL.size / 2, terrainSize: FIREBALL.terrainSize / 2, directDamage: 12, splashDamage: 9 });
  });

  it('deals 12 with each ball that hits', () => {
    const sim = duel([U.SplitFire]);
    for (const shot of [0, 1, 2]) hit(sim, SpellId.Fireball, shot);
    sim.step();
    expect(sim.getPlayer(1)!.hp).toBe(C.maxHp - 36);
  });

  it('makes a fireball jump about as strong as one ball does', () => {
    const [one, three] = [[], [U.SplitFire]].map((upgrades) => {
      const sim = duel(upgrades);
      throwAt(sim, AIM.down);
      let up = 0;
      for (let i = 0; i < 20; i++) {
        sim.step();
        up = Math.min(up, sim.getPlayer(0)!.vy);
      }
      return -up;
    }) as [number, number];
    expect(one).toBeGreaterThan(500);
    expect(Math.abs(three / one - 1)).toBeLessThan(0.12);
  });
});

describe('Shatter', () => {
  const frozen = (sim: Simulation): boolean => statusOf(sim.getPlayer(1)!, StatusId.Frozen) !== undefined;

  it('deals 40% more to the frozen, which ends the freeze', () => {
    const sim = duel([U.Shatter]);
    hit(sim, SpellId.Fireball);
    sim.step();
    expect(sim.getPlayer(1)!.hp).toBe(80); // not frozen: as usual
    hit(sim, SpellId.Icicles);
    sim.step();
    expect([sim.getPlayer(1)!.hp, frozen(sim)]).toEqual([70, true]);
    hit(sim, SpellId.Fireball);
    sim.step();
    expect([sim.getPlayer(1)!.hp, frozen(sim)]).toEqual([70 - idiv(FIREBALL.directDamage * 140, 100), false]);
  });

  it('leaves the freeze alone without it, and with icicles', () => {
    for (const [upgrades, spell] of [[[], SpellId.Fireball], [[U.Shatter], SpellId.Icicles]] as const) {
      const sim = duel([...upgrades]);
      for (const s of [SpellId.Icicles, spell]) {
        hit(sim, s);
        sim.step();
      }
      expect(frozen(sim)).toBe(true);
    }
  });

  it('counts for all balls of Split Fire that hit within 50 ms of each other', () => {
    for (const [apart, damage] of [[0, 16 * 3], [1, 16 * 3], [2, 16 + 16 + 12]] as const) {
      const sim = duel([U.Shatter, U.SplitFire]);
      hit(sim, SpellId.Icicles);
      sim.step();
      for (const shot of [0, 1, 2]) {
        hit(sim, SpellId.Fireball, shot);
        for (let i = 0; i < apart; i++) sim.step();
      }
      sim.step();
      expect([apart, sim.getPlayer(1)!.hp]).toEqual([apart, C.maxHp - 10 - damage]);
    }
  });

  it('needs a direct hit: splash neither breaks the freeze nor deals more', () => {
    const sim = duel([U.Shatter]);
    hit(sim, SpellId.Icicles);
    sim.step();
    const { x, y } = sim.getPlayer(1)!, before = sim.getPlayer(1)!.hp;
    // Into the floor beside them.
    (sim.state.projectiles as ProjectileState[]).push({ owner: 0, spawnTick: sim.tick, slot: 0, shot: 0, spell: SpellId.Fireball, x: x - px(40), y: y + px(20), vx: 0, vy: px(12), age: 0, rewind: 0, charged: 0, hits: [] });
    for (let i = 0; i < 4; i++) sim.step();
    expect(before - sim.getPlayer(1)!.hp).toBeGreaterThan(0);
    expect(before - sim.getPlayer(1)!.hp).toBeLessThanOrEqual(FIREBALL.splashDamage);
    expect(frozen(sim)).toBe(true);
  });
});
