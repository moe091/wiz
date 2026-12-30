import { describe, expect, it } from 'vitest';
import {
  Button, DEFAULT_LOADOUT, DEFAULT_PLAYER_CONFIG as C, NEUTRAL_INPUT, NO_SPELL, SLAM, SPELL_SLOTS, Simulation, SpellId, UPGRADES, UpgradeId as U, addSpells, addToBuild, canTake,
  StatusId, eventKey, makeConfig, px, readConfig, slotOf, spellsOf, statusOf, writeConfig, type PlayerState, type SimEvent,
} from '../src/index.js';
import { flatMap, standing } from './fixtures.js';

/** Player 0 is `up` px above the ground at x = 400 with slam on Cast3, player 1 stands at `x`. */
function above(up: number, x = 1200, extra: { sides?: [number, number]; upgrades?: number[] } = {}): Simulation {
  const sim = new Simulation(flatMap([], [standing(400), standing(x)]), { config: { player: { spawnProtectTicks: 0 } } });
  sim.addPlayer(0, { upgrades: [U.Slam, ...(extra.upgrades ?? [])], ...(extra.sides ? { side: extra.sides[0] } : {}) });
  sim.addPlayer(1, extra.sides ? { side: extra.sides[1] } : {});
  sim.step();
  (sim.getPlayer(0) as PlayerState).y -= px(up);
  sim.step();
  return sim;
}

const press = (sim: Simulation, buttons: number): readonly SimEvent[] => {
  sim.setInput(0, { ...NEUTRAL_INPUT, buttons });
  return sim.step();
};
/** Until it has landed. Returns the ticks it took and all events. */
function slam(sim: Simulation, held = 0): { ticks: number; events: SimEvent[] } {
  const events = [...press(sim, Button.Cast3)];
  let ticks = 0;
  while (sim.getPlayer(0)!.slamSlot >= 0 && ticks < 400) {
    events.push(...press(sim, held));
    ticks++;
  }
  return { ticks, events };
}

describe('spells to pick', () => {
  it('go in the next free slot, and leave the others where they are', () => {
    const sim = above(0);
    expect(slotOf(sim.getPlayer(0)!, SpellId.Slam)).toBe(SPELL_SLOTS[2]);
    expect(slotOf(sim.getPlayer(1)!, SpellId.Slam)).toBeUndefined();
    const _ = NO_SPELL;
    expect(addSpells([_, 1, _, 0, _], [2], 3)).toEqual([2, 1, _, 0, _]);
    expect(addSpells([0, 1, _, _, 2], [2, 7], 3)).toEqual([0, 1, _, _, 2]); // has it already; no such spell
    expect(addSpells([0, 1, 0, 1, 0], [2], 3)).toEqual([0, 1, 0, 1, 0]); // full
  });

  it('are offered once, and only while there is a free slot', () => {
    expect([canTake([], U.Slam), canTake([U.Slam], U.Slam)]).toEqual([true, false]);
    expect(spellsOf(addToBuild([], U.Slam))).toEqual([...DEFAULT_LOADOUT, SpellId.Slam]);
    const more = [...UPGRADES, ...[10, 11, 12].map((id) => ({ ...UPGRADES[U.Slam]!, group: `spell ${id}`, effects: { ...UPGRADES[U.Slam]!.effects, gives: [id] } }))], n = UPGRADES.length;
    expect(canTake([U.Slam, n], n + 1, more)).toBe(true);
    expect(canTake([U.Slam, n, n + 1], n + 2, more)).toBe(false);
  });

  it('travel with the config', () => {
    const cfg = makeConfig();
    expect(cfg.upgrades[U.Slam]!.gives).toEqual([SpellId.Slam]);
    expect(readConfig(writeConfig(cfg))).toEqual(cfg);
    for (const gives of [[-1], [0, 1, 2, 0, 1, 2]]) expect(() => makeConfig({ upgrades: [{ stats: [], spells: [], whenHurt: [], gives }] })).toThrow(RangeError);
  });
});

describe('Slam', () => {
  it('shoots straight down at once, faster than a dash, until it lands', () => {
    const sim = above(300), { x, y } = sim.getPlayer(0)!;
    (sim.getPlayer(0) as PlayerState).vx = px(5);
    press(sim, Button.Cast3);
    const start = sim.getPlayer(0)!, from = start.y;
    expect(start.slamSlot).toBe(2);
    expect(start.mana).toBe(C.maxMana - SLAM.manaCost);
    press(sim, 0);
    expect(sim.getPlayer(0)!.y - from).toBe(SLAM.speed);
    expect(SLAM.speed).toBeGreaterThan(C.dashSpeed);
    const at = sim.getPlayer(0)!.x;
    const { ticks } = slam(sim);
    const p = sim.getPlayer(0)!;
    expect(ticks).toBeLessThan((px(300) / SLAM.speed) + 2);
    expect(p).toMatchObject({ x: at, vx: 0, vy: 0, grounded: 1, slamSlot: -1 });
    expect(p.y).toBeGreaterThan(y);
    expect(Math.abs(p.x - x)).toBeLessThan(px(12));
    expect(p.cooldown2).toBeGreaterThan(0);
  });

  it('can\'t be cast on the ground, and costs nothing there', () => {
    const sim = above(0);
    for (let i = 0; i < 5; i++) press(sim, Button.Cast3);
    expect(sim.getPlayer(0)).toMatchObject({ slamSlot: -1, mana: C.maxMana, cooldown2: 0 });
  });

  it('can\'t be steered, and leaves no room for a dash, a jump or another spell until it lands', () => {
    const plain = above(300), busy = above(300);
    slam(plain);
    const { events } = slam(busy, Button.Right | Button.Up | Button.Dash | Button.Levitate | Button.Cast1);
    expect(busy.getPlayer(0)!.x).toBe(plain.getPlayer(0)!.x);
    expect(busy.getPlayer(0)!.y).toBe(plain.getPlayer(0)!.y);
    const landed = events.find((e) => e.type === 'land')!.tick;
    expect(events.filter((e) => e.player === 0 && e.tick < landed).map((e) => [e.type, e.other])).toEqual([['cast', SpellId.Slam]]);
  });

  it('is not stopped by being pushed', () => {
    const sim = above(400), p = sim.getPlayer(0) as PlayerState;
    press(sim, Button.Cast3);
    Object.assign(p, { vx: -px(6), vy: -px(12) }); // blown upwards
    const { x, y } = p;
    press(sim, 0);
    expect(sim.getPlayer(0)).toMatchObject({ x, y: y + SLAM.speed });
  });

  /** Player 1's projectile, right on player 0. */
  const shoot = (sim: Simulation, spell: number): void => {
    const p = sim.getPlayer(0)!;
    sim.state.projectiles.push({ owner: 1, spawnTick: sim.tick, slot: 0, shot: 0, spell, x: p.x + px(10), y: p.y + (p.slamSlot >= 0 ? SLAM.speed : 0) + px(18), vx: 0, vy: 0, age: 0, rewind: 0, charged: 0, hits: [] });
  };

  it.each([SpellId.Fireball, SpellId.Icicles])('makes the caster immune until 0.3 s after landing: neither hurt nor frozen (spell %i)', (spell) => {
    const sim = above(300, 1200);
    press(sim, Button.Cast3);
    press(sim, 0);
    (sim.getPlayer(0) as PlayerState).hp = 1;
    shoot(sim, spell);
    const events = press(sim, 0);
    expect(events.filter((e) => e.type === 'blocked').map((e) => [e.player, e.other])).toEqual([[0, 1]]);
    expect(events.some((e) => e.type === 'hit')).toBe(false);
    expect(sim.getPlayer(0)).toMatchObject({ hp: 1, blockedBy: 1, blockedTick: sim.tick });
    expect(statusOf(sim.getPlayer(0)!, StatusId.Frozen)).toBeUndefined();

    while (sim.getPlayer(0)!.slamSlot >= 0) press(sim, 0);
    const landed = sim.tick;
    while (statusOf(sim.getPlayer(0)!, StatusId.Immune)) press(sim, 0);
    expect(sim.tick - landed).toBe(SLAM.immuneTicks);
    shoot(sim, spell);
    expect(press(sim, 0).some((e) => e.type === 'hit')).toBe(true);
    expect(sim.getPlayer(0)!.respawnTicks).toBeGreaterThan(0);
  });

  it('hits whoever is on the way once, pushes them away, and spares them the shockwave', () => {
    const sim = above(400, 415), victim = sim.getPlayer(1) as PlayerState;
    victim.y -= px(200);
    let hits: SimEvent[] = [], vx = 0;
    press(sim, Button.Cast3);
    for (let i = 0; i < 60; i++) {
      hits = [...hits, ...press(sim, 0).filter((e) => e.type === 'hit')];
      if (hits.length === 1 && vx === 0) vx = victim.vx;
    }
    expect(hits.map((e) => [e.player, e.other, e.value])).toEqual([[1, 0, SLAM.directDamage]]);
    expect(vx).toBeGreaterThan(0); // they were to the right
  });

  it('makes a shockwave: most damage at its centre, none at its edge, a push up, and nothing for the caster', () => {
    const damage = (x: number): number => {
      const sim = above(200, x), mine = sim.getPlayer(0)!.hp;
      const { events } = slam(sim);
      expect(sim.getPlayer(0)!.hp).toBe(mine);
      expect(sim.getPlayer(0)!.vy).toBe(0);
      const dealt = events.filter((e) => e.type === 'hit').reduce((n, e) => n + e.value, 0);
      if (dealt > 0) expect(sim.getPlayer(1)!.vy).toBeLessThan(0);
      return dealt;
    };
    // Players are 20 px wide; the caster lands at 400 with the centre at 410.
    const [near, further, out] = [damage(460), damage(500), damage(537)];
    expect(near).toBeGreaterThan(further!);
    expect(further).toBeGreaterThan(0);
    expect(near).toBeLessThanOrEqual(SLAM.splashDamage);
    expect(out).toBe(0);
  });

  it('has a shockwave as strong two players up as on the ground, and none above that', () => {
    const damage = (up: number, x: number): number => {
      const sim = above(300, x), victim = sim.getPlayer(1) as PlayerState, ground = victim.y;
      let n = 0;
      press(sim, Button.Cast3);
      while (sim.getPlayer(0)!.slamSlot >= 0) {
        Object.assign(victim, { y: ground - px(up), vy: 0 });
        n += press(sim, 0).reduce((sum, e) => sum + (e.type === 'hit' ? e.value : 0), 0);
      }
      return n;
    };
    expect(damage(68, 490)).toBe(damage(0, 490));
    expect(damage(68, 490)).toBeGreaterThan(0);
    expect(damage(76, 490)).toBe(0);
  });

  it('leaves allies alone', () => {
    const sim = above(200, 405, { sides: [1, 1] });
    expect(slam(sim).events.filter((e) => e.type === 'hit')).toEqual([]);
  });

  it('checks its targets where the caster saw them', () => {
    const sim = above(300, 400), victim = sim.getPlayer(1) as PlayerState;
    for (let i = 0; i < 12; i++) press(sim, 0); // history of standing there
    (sim.getPlayer(0) as PlayerState).y -= px(120);
    sim.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Cast3, viewDelay: 200 });
    sim.step();
    const hits: SimEvent[] = [];
    while (sim.getPlayer(0)!.slamSlot >= 0) {
      // They have walked off, but on the caster's screen they are still there for a moment.
      if (sim.getPlayer(0)!.y + px(36) > victim.y - SLAM.speed * 4) victim.x = px(900);
      hits.push(...press(sim, 0).filter((e) => e.type === 'hit'));
    }
    expect(hits.map((e) => e.value)).toEqual([SLAM.directDamage]);
  });

  it('goes on identically from any snapshot', () => {
    const a = above(400, 412);
    (a.getPlayer(1) as PlayerState).y -= px(150);
    press(a, Button.Cast3);
    for (let cut = 0; cut < 40; cut++) {
      const b = new Simulation(flatMap([], [standing(400), standing(412)]), { config: { player: { spawnProtectTicks: 0 } } });
      b.restore(a.snapshot());
      expect(b.hash()).toBe(a.hash());
      expect(press(b, 0).map(eventKey)).toEqual(press(a, 0).map(eventKey));
      expect(b.hash()).toBe(a.hash());
    }
  });
});
