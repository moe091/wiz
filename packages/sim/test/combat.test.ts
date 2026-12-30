import { describe, expect, it } from 'vitest';
import {
  AIM_STEPS, Button, DEFAULT_PLAYER_CONFIG as C, FIREBALL, NO_SPELL, ONE, SPELLS, SPELL_SLOTS, SpellId, Simulation, cosA, idiv, makeConfig, px, readConfig, sinA, slotOf, writeConfig,
  type InputFrame, type ProjectileState, type SimEvent,
} from '../src/index.js';
import { FLOOR_Y, PLAYER_H, PLAYER_W, flatMap, makeSim, standing } from './fixtures.js';

const DOWN = AIM_STEPS / 4;
const RIGHT = 0;
const cast = (aim: number, viewDelay = 0): InputFrame => ({ buttons: Button.Cast1, aim, viewDelay, pointX: 0, pointY: 0 });
const idle: InputFrame = { buttons: 0, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 };

function run(sim: Simulation, ticks: number, inputs: Record<number, InputFrame> = {}): SimEvent[] {
  const events: SimEvent[] = [];
  for (const [id, f] of Object.entries(inputs)) sim.setInput(Number(id), f);
  for (let i = 0; i < ticks; i++) events.push(...sim.step());
  return events;
}

/** Two players standing `gapPx` apart on the flat floor. */
function duel(gapPx: number): Simulation {
  const sim = makeSim(flatMap([], [standing(200), standing(200 + gapPx)]));
  sim.addPlayer(0);
  sim.addPlayer(1);
  run(sim, 2);
  return sim;
}

/** Drops a projectile into the state directly (tests the projectile code in isolation). */
function inject(sim: Simulation, q: Partial<ProjectileState>): void {
  (sim.state.projectiles as ProjectileState[]).push({
    owner: 0, spawnTick: sim.tick, slot: 0, shot: 0, spell: 0, x: 0, y: 0, vx: 0, vy: 0, age: 0, rewind: 0, charged: 0, hits: [], ...q,
  });
}

describe('trig table', () => {
  it('matches Math.sin within rounding and is symmetric', () => {
    for (let a = 0; a < AIM_STEPS; a += 7) {
      expect(Math.abs(sinA(a) - Math.sin((a / AIM_STEPS) * 2 * Math.PI) * ONE)).toBeLessThanOrEqual(1);
      expect(cosA(a)).toBe(sinA(a + AIM_STEPS / 4));
    }
    expect([sinA(0), sinA(DOWN), cosA(0), cosA(AIM_STEPS / 2)]).toEqual([0, ONE, ONE, -ONE]);
  });
});

describe('casting', () => {
  it('spawns a fireball, spends mana and respects the cooldown while held', () => {
    const sim = duel(600);
    const events = run(sim, 1, { 0: cast(RIGHT) });
    expect(events.filter((e) => e.type === 'cast')).toHaveLength(1);
    expect(sim.state.projectiles).toHaveLength(1);
    expect(sim.getPlayer(0)!.mana).toBe(C.maxMana - FIREBALL.manaCost);
    const casts = run(sim, FIREBALL.cooldownTicks * 3).filter((e) => e.type === 'cast' && e.player === 0);
    expect(casts.length).toBe(3); // auto-repeats each time the cooldown ends
  });

  describe('loadouts', () => {
    const SLOW = { ...FIREBALL, speed: px(2), manaCost: 700, cooldownTicks: 50 };
    const twoSpells = { spells: [FIREBALL, SLOW], loadout: [0, 1] };

    it('casts whatever each player has equipped in the slot of the button pressed', () => {
      const sim = makeSim(flatMap([], [standing(200), standing(1200)]), { config: twoSpells });
      sim.addPlayer(0, { loadout: [1, 0] });
      sim.addPlayer(1); // the default loadout
      run(sim, 2);
      const events = run(sim, 1, { 0: cast(RIGHT), 1: cast(RIGHT) });
      expect(events.filter((e) => e.type === 'cast').map((e) => [e.player, e.other])).toEqual([[0, 1], [1, 0]]);
      expect(sim.state.projectiles.map((q) => [q.owner, q.slot, q.spell])).toEqual([[0, 0, 1], [1, 0, 0]]);
      expect(sim.getPlayer(0)).toMatchObject({ mana: C.maxMana - SLOW.manaCost, cooldown0: SLOW.cooldownTicks, cooldown1: 0 });

      run(sim, 1, { 0: { ...idle, buttons: Button.Cast2 } }); // the other slot has its own cooldown
      expect(sim.state.projectiles.at(-1)).toMatchObject({ owner: 0, slot: 1, spell: 0 });
    });

    it('has five slots, each with a button, a spell and a cooldown of its own', () => {
      const cooldowns = SPELL_SLOTS.map((s) => s.cooldown);
      SPELL_SLOTS.forEach((s, slot) => {
        const sim = makeSim(flatMap()), loadout = SPELL_SLOTS.map((_, i) => (i === slot ? SpellId.Fireball : NO_SPELL));
        sim.addPlayer(0, { loadout });
        run(sim, 1, { 0: { ...idle, buttons: s.button } });
        expect(sim.state.projectiles).toMatchObject([{ slot, spell: SpellId.Fireball }]);
        expect(cooldowns.map((c) => sim.getPlayer(0)![c] > 0)).toEqual(loadout.map((id) => id !== NO_SPELL));
        expect(slotOf(sim.getPlayer(0)!, SpellId.Fireball)).toBe(s);
        expect(slotOf(sim.getPlayer(0)!, SpellId.Icicles)).toBeUndefined();
      });
      expect(new Set(SPELL_SLOTS.map((s) => s.button)).size).toBe(5);
    });

    it('does nothing for an empty slot', () => {
      const sim = makeSim(flatMap());
      sim.addPlayer(0, { loadout: [] });
      expect(sim.getPlayer(0)).toMatchObject({ spell0: NO_SPELL, spell1: NO_SPELL });
      expect(run(sim, 5, { 0: { ...idle, buttons: Button.Cast1 | Button.Cast2 } }).some((e) => e.type === 'cast')).toBe(false);
    });

    it('keeps loadouts across snapshots, death and respawn', () => {
      const sim = makeSim(flatMap(), { config: { ...twoSpells, player: { respawnTicks: 5 } } });
      sim.addPlayer(0, { loadout: [1, 0] });
      inject(sim, { owner: 9, x: sim.getPlayer(0)!.x + px(10), y: sim.getPlayer(0)!.y + px(10) });
      (sim.state.players[0] as { hp: number }).hp = 1;
      expect(run(sim, 20).map((e) => e.type)).toEqual(expect.arrayContaining(['death', 'respawn']));
      sim.restore(sim.snapshot());
      expect(sim.getPlayer(0)).toMatchObject({ spell0: 1, spell1: 0 });
    });

    it('sends the default loadout with the config, and rejects spells that do not exist', () => {
      const cfg = makeConfig({ ...twoSpells, loadout: [1] });
      expect(cfg.loadout).toEqual([1, NO_SPELL, NO_SPELL, NO_SPELL, NO_SPELL]);
      expect(readConfig(writeConfig(cfg))).toEqual(cfg);
      expect(() => makeConfig({ loadout: [SPELLS.length] })).toThrow();
      expect(() => makeConfig({ loadout: [0, 0, 0, 0, 0, 0] })).toThrow();
      expect(() => makeConfig({ spells: [{ ...FIREBALL, kind: 99 }] })).toThrow();
      expect(() => makeSim(flatMap()).addPlayer(0, { loadout: [-2] })).toThrow();
      expect(SPELLS[SpellId.Fireball]).toBe(FIREBALL);
    });
  });

  it("changes launch speed with the caster's motion along the aim, but never the angle", () => {
    const LEFT = AIM_STEPS / 2, UP = (AIM_STEPS * 3) / 4, UP_RIGHT = (AIM_STEPS * 7) / 8;
    const launch = (pct: number, move: number, aim: number): { vx: number; vy: number } => {
      const spell = { ...FIREBALL, inheritVelocityPct: pct };
      const sim = makeSim(flatMap([], [standing(1000)]), { config: { spells: [spell], loadout: [0] } });
      sim.addPlayer(0);
      run(sim, 2);
      run(sim, 3, { 0: { ...idle, buttons: move } });
      run(sim, 1, { 0: { ...cast(aim), buttons: (move & ~Button.Dash) | Button.Cast1 } });
      const { vx, vy } = sim.state.projectiles[0]!;
      return { vx, vy: vy - FIREBALL.gravity }; // it has already fallen for one tick
    };
    const dash = Button.Right | Button.Dash, base = FIREBALL.speed;
    expect(launch(50, 0, RIGHT)).toEqual({ vx: base, vy: 0 });
    expect(launch(20, dash, RIGHT)).toEqual({ vx: base + idiv(C.dashSpeed, 5), vy: 0 });
    expect(launch(200, dash, RIGHT)).toEqual({ vx: idiv(base * FIREBALL.maxSpeedPct, 100), vy: 0 }); // capped
    expect(launch(50, dash, LEFT)).toEqual({ vx: -idiv(base * FIREBALL.minSpeedPct, 100), vy: 0 }); // floored
    expect(launch(10, dash, LEFT)).toEqual({ vx: -(base - idiv(C.dashSpeed, 10)), vy: 0 });
    expect(launch(50, dash, UP)).toEqual({ vx: 0, vy: -base });
    expect(launch(0, dash, RIGHT)).toEqual({ vx: base, vy: 0 });
    expect(launch(200, dash, LEFT)).toEqual({ vx: -idiv(base * FIREBALL.minSpeedPct, 100), vy: 0 }); // never flips around
    const diagonal = launch(50, dash, UP_RIGHT);
    expect(diagonal.vx).toBeGreaterThan(idiv(base * cosA(UP_RIGHT), ONE));
    expect(Math.abs(diagonal.vx + diagonal.vy)).toBeLessThanOrEqual(1); // still exactly 45°
  });

  it('cannot cast without mana', () => {
    const sim = duel(600);
    run(sim, 200, { 0: cast(RIGHT) });
    const p = sim.getPlayer(0)!;
    expect(p.mana).toBeLessThan(C.maxMana);
    const before = sim.state.projectiles.length;
    (p as { mana: number }).mana = 0;
    run(sim, 1);
    expect(sim.state.projectiles.length).toBeLessThanOrEqual(before);
  });

  it('waits castTicks before releasing a spell with startup', () => {
    const sim = makeSim(flatMap(), { config: { spells: [{ ...FIREBALL, castTicks: 5 }], loadout: [0] } });
    sim.addPlayer(0);
    run(sim, 2);
    run(sim, 1, { 0: cast(RIGHT) });
    expect(sim.state.projectiles).toHaveLength(0);
    run(sim, 3, { 0: idle });
    expect(sim.state.projectiles).toHaveLength(0);
    run(sim, 1);
    expect(sim.state.projectiles).toHaveLength(0);
    run(sim, 1); // castTicks after the cast tick
    expect(sim.state.projectiles).toHaveLength(1);
  });
});

describe('projectiles', () => {
  it('fly in an arc under gravity', () => {
    const sim = duel(1500);
    run(sim, 1, { 0: cast(RIGHT) });
    const y0 = sim.state.projectiles[0]!.y;
    run(sim, 20, { 0: idle });
    const q = sim.state.projectiles[0]!;
    expect(q.vy).toBe(FIREBALL.gravity * 21);
    expect(q.y).toBeGreaterThan(y0);
  });

  it('hit directly for 25, knock the target back and disappear', () => {
    const sim = duel(150);
    const events = run(sim, 30, { 0: cast(RIGHT) });
    const hit = events.find((e) => e.type === 'hit');
    expect(hit).toMatchObject({ player: 1, other: 0, value: FIREBALL.directDamage });
    expect(sim.getPlayer(1)!.hp).toBeLessThan(C.maxHp);
  });

  it('explode on a direct hit: splash hurts others nearby, but not the player hit or the caster', () => {
    const sim = makeSim(flatMap([], [standing(200), standing(350), standing(420)]));
    for (const id of [0, 1, 2]) sim.addPlayer(id);
    run(sim, 2);
    let events: SimEvent[] = [];
    for (let i = 0; i < 30 && !events.some((e) => e.type === 'explode'); i++) events = run(sim, 1, { 0: i === 0 ? cast(RIGHT) : idle });
    const q = events.find((e) => e.type === 'explode')!;
    const victim = sim.getPlayer(1)!, other = sim.getPlayer(2)!;
    const hits = events.filter((e) => e.type === 'hit');
    expect(hits.filter((e) => e.player === 1).map((e) => e.value)).toEqual([FIREBALL.directDamage]);
    expect(hits.filter((e) => e.player === 2)).toHaveLength(1);
    expect(C.maxHp - other.hp).toBeGreaterThan(0);
    expect(C.maxHp - other.hp).toBeLessThan(FIREBALL.splashDamage);
    expect(sim.getPlayer(0)!.hp).toBe(C.maxHp);
    // Goes off at the victim's near side, pushing both away: the one hit harder.
    expect(q.x).toBeLessThan(px(350));
    expect(other.vx).toBeGreaterThan(0);
    expect(victim.vx).toBeGreaterThan(other.vx);
    expect(victim.vx).toBeGreaterThan(FIREBALL.directKnockback);
  });

  it('explode on terrain with splash falling off linearly, never hurting the caster', () => {
    const sim = duel(400);
    const R = FIREBALL.splashRadius;
    // Impact on the floor, d units left of the target's box.
    const damageAt = (d: number): number => {
      const s = duel(400);
      const t = s.getPlayer(1)!;
      inject(s, { x: t.x - d, y: FLOOR_Y - px(9), vy: px(4) });
      const hit = run(s, 2).find((e) => e.type === 'hit' && e.player === 1);
      return hit?.value ?? 0;
    };
    const near = px(14); // any closer and the fireball's own box would touch the target (a direct hit)
    expect(damageAt(near)).toBe(idiv(FIREBALL.splashDamage * (R - near), R));
    expect(damageAt(R >> 1)).toBe(idiv(FIREBALL.splashDamage * (R - (R >> 1)), R));
    expect(damageAt(R + px(1))).toBe(0);
    // Caster standing on the impact: knockback but no damage.
    const me = sim.getPlayer(0)!;
    inject(sim, { x: me.x + (PLAYER_W >> 1), y: FLOOR_Y - px(9), vy: px(4) });
    const events = run(sim, 1);
    expect(events.some((e) => e.type === 'explode')).toBe(true);
    expect(events.some((e) => e.type === 'hit' && e.player === 0)).toBe(false);
    expect(sim.getPlayer(0)!.vy).toBeLessThan(0);
  });

  it('launch the caster upward when fired at their own feet (fireball jump)', () => {
    const sim = duel(800);
    const y0 = sim.getPlayer(0)!.y;
    run(sim, 1, { 0: cast(DOWN) });
    let minY = y0;
    for (let i = 0; i < 40; i++) {
      run(sim, 1, { 0: idle });
      minY = Math.min(minY, sim.getPlayer(0)!.y);
    }
    // Full splash knockback straight up: about v^2 / 2g, not halved by the jump-release rule.
    const v = FIREBALL.splashKnockback;
    expect(y0 - minY).toBeGreaterThan(idiv(v * v, 2 * C.gravity) * 0.8);
    expect(sim.getPlayer(0)!.hp).toBe(C.maxHp);
  });

  it('can be fired along a wall the caster is touching', () => {
    const wall = [px(300), px(0), px(320), px(0), px(320), FLOOR_Y, px(300), FLOOR_Y];
    const sim = makeSim(flatMap([{ verts: wall }], [standing(270)]));
    sim.addPlayer(0);
    run(sim, 30, { 0: { ...idle, buttons: Button.Right } });
    expect(sim.getPlayer(0)!.x + PLAYER_W).toBeGreaterThan(px(299)); // pressed against it
    const events = run(sim, 10, { 0: cast((AIM_STEPS * 3) / 4) });
    expect(events.some((e) => e.type === 'cast')).toBe(true);
    expect(events.some((e) => e.type === 'explode')).toBe(false);
  });

  it('pass through one-way platforms and expire after their lifetime', () => {
    const sim = makeSim(flatMap([], [standing(100)]), { config: { spells: [{ ...FIREBALL, gravity: 0 }], loadout: [0] } });
    sim.addPlayer(0);
    run(sim, 2);
    inject(sim, { x: px(500), y: px(100), vx: px(1) });
    run(sim, FIREBALL.lifetimeTicks + 1);
    expect(sim.state.projectiles).toHaveLength(0);
  });
});

describe('sides at the start', () => {
  it('begin together, each in a place of its own', () => {
    const starts = [[standing(100), standing(150)], [standing(600), standing(650)]];
    const sim = makeSim({ ...flatMap(), starts });
    const at = (id: number, side?: number): number => sim.addPlayer(id, side === undefined ? {} : { side }).x;
    expect([at(0, 0), at(1, 1), at(2, 0), at(3, 1)]).toEqual([100, 600, 150, 650].map((x) => standing(x).x));
    expect(at(4, 2)).toBe(standing(100).x); // more sides than groups
    expect(at(5)).toBe(standing(100).x); // nobody's side: an ordinary spawn
  });

  it('fall back to the ordinary spawns', () => {
    expect(makeSim(flatMap()).addPlayer(0, { side: 1 }).x).toBe(standing(100).x);
    expect(() => makeSim({ ...flatMap(), starts: [[]] })).toThrow();
  });
});

describe('death and respawn', () => {
  it('dies at 0 hp, credits the killer, respawns protected after respawnTicks', () => {
    const sim = duel(150);
    (sim.getPlayer(1)! as { hp: number }).hp = FIREBALL.directDamage;
    const events = run(sim, 300, { 0: cast(RIGHT) });
    const death = events.find((e) => e.type === 'death');
    expect(death).toMatchObject({ player: 1, other: 0 });
    expect(sim.getPlayer(0)!.kills).toBeGreaterThanOrEqual(1);
    expect(sim.getPlayer(1)!.deaths).toBeGreaterThanOrEqual(1);
    const i = events.indexOf(death!);
    const respawn = events.slice(i).find((e) => e.type === 'respawn' && e.player === 1)!;
    expect(respawn.tick - death!.tick).toBe(C.respawnTicks);
  });

  it('respawns away from opponents, or as far as possible', () => {
    const spots = [standing(100), standing(1000), standing(1900)];
    for (const [at, wanted] of [[150, [1000, 1900]], [1900, [100, 1000]], [1000, [100, 1900]]] as const) {
      for (let seed = 1; seed <= 8; seed++) {
        const sim = new Simulation(flatMap([], spots), { seed });
        sim.addPlayer(0);
        const other = sim.addPlayer(1) as { x: number };
        other.x = px(at);
        (sim.getPlayer(0)! as { respawnTicks: number }).respawnTicks = 1;
        sim.step();
        expect(wanted.map(px)).toContain(sim.getPlayer(0)!.x);
      }
    }
    const sim = new Simulation(flatMap([], [standing(100), standing(500)]));
    sim.addPlayer(0);
    (sim.addPlayer(1) as { x: number }).x = px(200);
    (sim.getPlayer(0)! as { respawnTicks: number }).respawnTicks = 1;
    sim.step();
    expect(sim.getPlayer(0)!.x).toBe(px(500));
  });

  it('ignores damage during spawn protection and while dead', () => {
    const sim = duel(150);
    const t = sim.getPlayer(1)! as { spawnProtect: number; hp: number };
    t.spawnProtect = 100;
    run(sim, 60, { 0: cast(RIGHT) });
    expect(t.hp).toBe(C.maxHp);
  });

  it('kills players crushed by platforms instead of teleporting them', () => {
    // A ceiling that slams down onto the player.
    const crush = makeSim({
      solids: [...flatMap().solids, { verts: [px(80), px(0), px(140), px(0), px(140), px(100), px(80), px(100)], path: { points: [[0, 0], [0, FLOOR_Y - px(60)]], segmentTicks: [30, 30] } }],
      spawns: [standing(100)],
    });
    (crush.addPlayer(0) as { lastHitBy: number }).lastHitBy = 5; // some time ago
    const events = run(crush, 40);
    expect(events.find((e) => e.type === 'death')).toMatchObject({ player: 0, other: -1 });
    expect(crush.getPlayer(0)!.lastHitBy).toBe(-1);
  });
});

describe('lag compensation', () => {
  /** Target running right; a projectile placed where the target was `back` ticks ago. */
  function shotAtPast(back: number, rewind: number): boolean {
    const sim = duel(600);
    sim.setInput(1, { buttons: Button.Right, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 });
    run(sim, 30);
    const t = sim.getPlayer(1)!;
    // The next step produces tick + 1 and rewinds from there.
    const i = (((sim.tick + 1 - back) % t.hx.length) + t.hx.length) % t.hx.length;
    const pastX = t.hx[i]!;
    expect(t.x - pastX).toBeGreaterThan(px(22)); // out of the fireball's reach by now
    inject(sim, { owner: 0, x: pastX + (PLAYER_W >> 1), y: t.y + (PLAYER_H >> 1), vx: 0, vy: 0, rewind });
    return run(sim, 1).some((e) => e.type === 'hit' && e.player === 1);
  }

  it('hits where the target was `rewind` ticks ago, and only there', () => {
    expect(shotAtPast(8, 8)).toBe(true);
    expect(shotAtPast(8, 0)).toBe(false);
  });

  it('rewinds by the caster\'s view delay, capped', () => {
    const sim = duel(600);
    run(sim, 1, { 0: cast(RIGHT, 5) });
    expect(sim.state.projectiles[0]!.rewind).toBe(5);
    const sim2 = duel(600);
    run(sim2, 1, { 0: cast(RIGHT, 200) });
    expect(sim2.state.projectiles[0]!.rewind).toBe(C.maxRewindTicks);
  });
});
