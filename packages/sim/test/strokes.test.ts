import { describe, expect, it } from 'vitest';
import {
  Button, DEFAULT_PLAYER_CONFIG as C, ICICLES as DEF, NEUTRAL_INPUT, SPELLS, SUBPX, Simulation, SpellId, dropDelay, idiv, makeConfig, px, rect, shotId, strokeDrops,
  strokeLength, type MapDef, type SimEvent,
} from '../src/index.js';
import { flatMap, makeSim, standing } from './fixtures.js';

/** The floor is at y = 600; the caster stands at x = 100. */
const setup = (others: number[] = [], extra: MapDef['solids'] = []): Simulation => {
  const sim = makeSim(flatMap(extra, [100, ...others].map((x) => standing(x))));
  [0, ...others.map((_, i) => i + 1)].forEach((id) => sim.addPlayer(id, { loadout: [SpellId.Fireball, SpellId.Icicles] }));
  return sim;
};

/** Draws a straight line from (x0, y0) to (x1, y1) over `ticks`, then lets go, up to and including the tick that casts it. */
function draw(sim: Simulation, [x0, y0, x1, y1]: [number, number, number, number], ticks = 21): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const t = i / (ticks - 1);
    sim.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Cast2, pointX: Math.round(x0 + (x1 - x0) * t), pointY: Math.round(y0 + (y1 - y0) * t) });
    events.push(...sim.step());
  }
  sim.setInput(0, NEUTRAL_INPUT);
  events.push(...sim.step());
  return events;
}

const steps = (sim: Simulation, n: number): SimEvent[] => Array.from({ length: n }, () => [...sim.step()]).flat();

describe('icicles', () => {
  it('appear one by one along the line, in the order it was drawn', () => {
    const sim = setup();
    const cast = draw(sim, [800, 200, 350, 200]).find((e) => e.type === 'cast')!; // right to left
    expect(cast).toMatchObject({ player: 0, other: 1 });
    expect(sim.getPlayer(0)).toMatchObject({ mana: C.maxMana - DEF.manaCost, cooldown1: DEF.cooldownTicks });

    const born: { x: number; tick: number }[] = [];
    for (let i = 0; i < 60; i++) {
      if (i > 0) sim.step();
      for (const q of sim.state.projectiles) if (q.spawnTick === sim.tick) born.push({ x: Math.round(q.x / SUBPX), tick: sim.tick - cast.tick });
    }
    expect(born.map((b) => b.x)).toEqual([800, 750, 700, 650, 600, 550, 500, 450, 400, 350]);
    expect(born.map((b) => b.tick)).toEqual(born.map((_, i) => dropDelay(DEF, i)));
    expect(born[0]!.tick).toBe(0); // the moment the button is let go
    expect(born[9]!.tick - born[0]!.tick).toBeGreaterThanOrEqual(40);
    steps(sim, 120);
    expect(sim.state.projectiles).toHaveLength(0); // they broke on the floor
  });

  it('hurt who they land on, 10 each, but not the caster', () => {
    const sim = setup([500]);
    const events = [...draw(sim, [60, 350, 550, 350]), ...steps(sim, 150)];
    const hits = events.filter((e) => e.type === 'hit');
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h).toMatchObject({ player: 1, other: 0, value: 10 });
    expect(sim.getPlayer(0)!.hp).toBe(C.maxHp);
  });

  it('cost nothing when let go early, held in place, or cut short by death', () => {
    for (const cancel of [
      (sim: Simulation) => draw(sim, [300, 200, 700, 200], DEF.drawMinTicks - 1),
      (sim: Simulation) => draw(sim, [300, 200, 310, 200]),
      (sim: Simulation) => {
        sim.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Cast2, pointX: 300 });
        const events = steps(sim, 30);
        Object.assign(sim.getPlayer(0)!, { hp: 0, respawnTicks: 100 });
        return events;
      },
    ]) {
      const sim = setup(), events = [...cancel(sim), ...steps(sim, 60)];
      expect(events.some((e) => e.type === 'cast')).toBe(false);
      expect(sim.getPlayer(0)).toMatchObject({ mana: C.maxMana, cooldown1: 0 });
      expect(sim.state).toMatchObject({ strokes: [], projectiles: [] });
    }
  });

  it('need their ends 120 px apart, however long the line in between', () => {
    const drawn = (path: (t: number) => [number, number]): boolean => {
      const sim = setup();
      for (let i = 0; i <= 40; i++) {
        const [x, y] = path(i / 40);
        sim.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Cast2, pointX: Math.round(x), pointY: Math.round(y) });
        sim.step();
      }
      sim.setInput(0, NEUTRAL_INPUT);
      return sim.step().some((e) => e.type === 'cast');
    };
    expect(drawn((t) => [400 + 60 * Math.cos(t * 6.28), 300 + 60 * Math.sin(t * 6.28)])).toBe(false); // a circle: 377 px long
    expect(drawn((t) => [400 + 119 * t, 300])).toBe(false);
    expect(drawn((t) => [400 + 120 * t, 300])).toBe(true);
    expect(drawn((t) => [400, 300 - 120 * t])).toBe(true);
  });

  it('are not drawn again until the button has been let go', () => {
    const sim = setup();
    draw(sim, [300, 200, 700, 200]);
    sim.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Cast2 });
    steps(sim, DEF.cooldownTicks + DEF.drawSpreadTicks); // held through the cooldown: starts once, when it is over
    expect(sim.state.strokes).toHaveLength(1);
    Object.assign(sim.state, { strokes: [] });
    steps(sim, 10);
    expect(sim.state.strokes).toHaveLength(0);
  });

  it('leave the other hand free: fireballs can be thrown while drawing', () => {
    const sim = setup();
    sim.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Cast1 | Button.Cast2 });
    steps(sim, 2); // one starts per tick
    expect(sim.state.strokes).toHaveLength(1);
    expect(sim.state.projectiles).toHaveLength(1);
  });

  it('follow the pointer for as long as the button is held, up to a limit', () => {
    const sim = setup();
    draw(sim, [200, 300, 800, 300], 60); // three times as long as the shortest hold and more
    expect(strokeLength(sim.state.strokes[0]!.points)).toBe(px(600));
    const long = setup();
    long.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Cast2, pointX: 300, pointY: 300 });
    steps(long, 1000);
    expect(long.state.strokes[0]!.points.length).toBeLessThanOrEqual(DEF.drawMaxTicks + 4);
  });

  it('hit a player they appear on at once, and say where they broke', () => {
    const sim = setup([500]);
    const events = draw(sim, [510, 580, 510, 400]); // the first one right on them
    expect(events.filter((e) => e.type === 'hit')).toHaveLength(1);
    expect(events.find((e) => e.type === 'explode')).toMatchObject({ player: 0, other: 1, value: shotId({ spawnTick: sim.tick, slot: 1, shot: 0 }), x: px(510) });
  });

  it('hit with their whole length, not just the tip', () => {
    const sim = setup([500]), victim = sim.getPlayer(1)! as { y: number };
    draw(sim, [510, 300, 640, 300]);
    steps(sim, 12); // well below 340 by now
    expect(sim.getPlayer(1)!.hp).toBe(C.maxHp);
    const q = sim.state.projectiles[0]!;
    victim.y = q.y - (DEF.size >> 1) - px(20) - C.height + px(16); // beside the crown, above the tip's own hitbox
    expect(steps(sim, 1).some((e) => e.type === 'hit')).toBe(true);
  });

  it('slow who they hit by 30% for 2.5 s, not adding up', () => {
    const sim = setup([500]);
    Object.assign(sim.getPlayer(1)!, { hp: 1000 }); // or all ten would kill
    const hits = [...draw(sim, [510, 590, 510, 465]), ...steps(sim, 60)].filter((e) => e.type === 'hit');
    expect(hits.length).toBeGreaterThan(2);
    sim.setInput(1, { ...NEUTRAL_INPUT, buttons: Button.Right });
    steps(sim, 20);
    expect(sim.getPlayer(1)!.vx).toBe(idiv(C.maxRunSpeed * 70, 100));
    steps(sim, DEF.freezeTicks);
    expect(sim.getPlayer(1)).toMatchObject({ statuses: [], vx: C.maxRunSpeed });
  });

  it('break on the floor when drawn just above it', () => {
    const sim = setup();
    draw(sim, [300, 560, 700, 560]);
    let lowest = 0;
    for (let i = 0; i < 100; i++) {
      sim.step();
      for (const q of sim.state.projectiles) lowest = Math.max(lowest, q.y / SUBPX);
    }
    expect(lowest).toBeGreaterThan(560);
    expect(lowest).toBeLessThan(600);
  });

  it('fall out of a platform they were drawn in', () => {
    const sim = setup([], [rect(px(300), px(200), px(400), px(20))]);
    draw(sim, [320, 205, 680, 205]);
    let lowest = 0;
    for (let i = 0; i < 100; i++) {
      sim.step();
      for (const q of sim.state.projectiles) lowest = Math.max(lowest, q.y / SUBPX);
    }
    expect(lowest).toBeGreaterThan(500);
  });

  it('cannot be drawn out of range, whatever the client claims', () => {
    const sim = setup();
    sim.setInput(0, { ...NEUTRAL_INPUT, buttons: Button.Cast2, pointX: 30000, pointY: -30000 });
    steps(sim, 20);
    const p = sim.getPlayer(0)!, pts = sim.state.strokes[0]!.points;
    for (let i = 0; i < pts.length; i += 2) expect(Math.hypot(pts[i]! - p.x, pts[i + 1]! - p.y)).toBeLessThan(DEF.range + px(30));
  });

  it('survive a snapshot at any moment', () => {
    const a = setup([400]), b = setup();
    for (let t = 0; t < 140; t++) {
      a.setInput(0, { ...NEUTRAL_INPUT, buttons: t < 40 ? Button.Cast2 : 0, pointX: 300 + t * 7, pointY: 300 - (t % 9) * 5 });
      b.restore(a.snapshot());
      a.step();
      b.step();
      expect(b.hash()).toBe(a.hash());
    }
    const bad = setup();
    draw(bad, [300, 200, 700, 200]);
    const data = bad.snapshot();
    expect(() => b.restore(data.slice(0, -1))).toThrow(RangeError);
  });

  it('rejects definitions the sim could not run', () => {
    const with_ = (o: object) => () => makeConfig({ spells: [SPELLS[0]!, { ...DEF, ...o }], loadout: [0, 1] });
    expect(with_({})).not.toThrow();
    for (const o of [{ drawCount: 1 }, { drawMinTicks: 0 }, { drawMaxTicks: 5 }, { drawSpreadTicks: -1 }, { drawCount: 33 }, { count: 0 }, { count: 33 }, { fanAngle: -1 }, { shatterPct: -1 }, { cooldownTicks: 10 }, { freezePct: 100 }]) expect(with_(o)).toThrow(RangeError);
  });
});

describe('strokeDrops', () => {
  it('spaces points evenly around corners, both ends included', () => {
    const path = [0, 0, 300, 0, 300, 100, 300, 600];
    expect(strokeLength(path)).toBe(900);
    expect(strokeDrops(path, 4)).toEqual([[0, 0], [300, 0], [300, 300], [300, 600]]);
  });
});
