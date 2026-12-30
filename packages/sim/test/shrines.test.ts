import { describe, expect, it } from 'vitest';
import { SUBPX, Simulation, px, readConfig, readState, writeConfig, writeState, type MapDef, type RulesConfig, type SimEvent } from '../src/index.js';
import { flatMap, standing } from './fixtures.js';

/** Three areas side by side, 400 px wide with 200 px between them. Pulses every 10 ticks, the first shrine open after 5. */
const areas = [200, 800, 1400].map((x) => ({ x: px(x), y: px(300), w: px(400), h: px(300) }));
const def: MapDef = { ...flatMap([], [standing(100), standing(700), standing(300)]), shrines: areas };
const RULES: Partial<RulesConfig> = { shrines: 1, shrineFirstTicks: 5, shrineNextTicks: 20, shrinePulseTicks: 10 };

/** Players by side, all standing in the first shrine unless put elsewhere. */
function setup(sides: number[], rules: Partial<RulesConfig> = {}, seed = 1) {
  const sim = new Simulation(def, { seed, config: { rules: { ...RULES, ...rules } } });
  sides.forEach((side, id) => sim.addPlayer(id, { side }));
  const events: SimEvent[] = [];
  const put = (id: number, area: number | null): void => {
    Object.assign(sim.getPlayer(id)!, { x: area === null ? px(20) : areas[area]!.x + px(50 + id * 30) });
  };
  const run = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) events.push(...sim.step().filter((e) => e.type.startsWith('shrine')));
  };
  const first = sim.state.shrine!.area;
  sides.forEach((_, id) => put(id, first));
  run(5);
  return { sim, events, put, run, first, get shrine() { return sim.state.shrine!; } };
}

describe('shrines', () => {
  it('open after a wait, one at a time', () => {
    const t = setup([0]);
    expect(t.shrine).toMatchObject({ opensIn: 0, progress: 0, side: -1, claims: 0 });
    expect(t.events).toMatchObject([{ type: 'shrineOpen', tick: 5, value: t.first }]);
  });

  it('fill faster the more players a side has there', () => {
    const progress = (sides: number[]): number => {
      const t = setup(sides);
      t.run(10);
      return t.shrine.progress;
    };
    expect([[0], [0, 0], [0, 0, 0], [0, 0, 1], [0, 1], [0, 1, 2], [0, 0, 1, 2]].map(progress)).toEqual([10, 20, 30, 10, 0, 0, 10]);
  });

  it('count the average between pulses, not who steps in at the last moment', () => {
    const t = setup([0]);
    t.put(0, null);
    t.run(5);
    t.put(0, t.first);
    t.run(5);
    expect(t.shrine.progress).toBe(5);
  });

  it('have to be undone before another side makes progress', () => {
    const t = setup([0, 1, 1]);
    t.put(1, null);
    t.put(2, null);
    t.run(10);
    expect(t.shrine).toMatchObject({ side: 0, progress: 10 });
    t.put(0, null);
    t.put(1, t.first);
    t.run(10);
    expect(t.shrine).toMatchObject({ side: -1, progress: 0 });
    t.run(5);
    t.put(2, t.first);
    t.run(5);
    expect(t.shrine).toMatchObject({ side: 1, progress: 15 });
    t.put(0, t.first); // two against one, still theirs
    t.run(10);
    expect(t.shrine).toMatchObject({ side: 1, progress: 25 });
  });

  it('go past neutral in one pulse with what is left over', () => {
    const t = setup([0, 1, 1]);
    t.put(1, null);
    t.put(2, null);
    t.run(10);
    t.put(0, null);
    t.put(1, t.first);
    t.put(2, t.first);
    t.run(10);
    expect(t.shrine).toMatchObject({ side: 1, progress: 10 });
  });

  it('slowly go back to neutral when nobody is there', () => {
    const t = setup([0]);
    t.run(10);
    t.put(0, null);
    t.run(10);
    expect(t.shrine).toMatchObject({ side: 0, progress: 7 });
    t.run(30);
    expect(t.shrine).toMatchObject({ side: -1, progress: 0 });
  });

  it('don\'t count the dead, nor those without a side', () => {
    const t = setup([0, 1]);
    Object.assign(t.sim.getPlayer(1)!, { hp: 0, respawnTicks: 1000 });
    t.run(10);
    expect(t.shrine).toMatchObject({ side: 0, progress: 10 });
    expect(setup([-1]).shrine.presence).toEqual([]);
  });

  it('are claimed when full: the side and those who were there are told, and another one follows', () => {
    const t = setup([0, 0, 1]);
    t.put(1, null);
    t.put(2, null);
    t.run(99);
    expect(t.shrine.claims).toBe(0);
    t.run(1);
    expect(t.events.slice(1)).toMatchObject([
      { type: 'shrineClaim', player: -1, other: 0, value: t.first },
      { type: 'shrineHelp', player: 0, other: 0, value: t.first },
    ]);
    expect(t.shrine).toMatchObject({ claims: 1, lastSide: 0, opensIn: 20, progress: 0, side: -1 });
    expect(t.shrine.area).not.toBe(t.first);
    t.run(20);
    expect(t.shrine.opensIn).toBe(0);
  });

  it('come in any order, but never the same twice in a row', () => {
    const firsts = new Set<number>(), steps = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const t = setup([0], { shrineFull: 10, shrineNextTicks: 1 }, seed);
      firsts.add(t.first);
      for (let i = 0; i < 10; i++) {
        const { area, claims } = t.shrine;
        t.put(0, area);
        for (let k = 0; k < 40 && t.shrine.claims === claims; k++) t.run(1);
        steps.add(`${area}>${t.shrine.area}`);
      }
    }
    expect([...firsts].sort()).toEqual([0, 1, 2]);
    expect([...steps].sort()).toEqual(['0>1', '0>2', '1>0', '1>2', '2>0', '2>1']);
  });

  it('keep people from respawning in them while open', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const t = setup([0], {}, seed);
      Object.assign(t.sim.getPlayer(0)!, { hp: 0, respawnTicks: 1 });
      t.run(1);
      const a = areas[t.shrine.area]!, { x, respawnTicks } = t.sim.getPlayer(0)!;
      expect(respawnTicks).toBe(0);
      expect(x >= a.x - px(10) && x < a.x + a.w - px(10), `${x / SUBPX} in ${t.shrine.area}`).toBe(false);
    }
  });

  it('exist only where the rules and the level have them', () => {
    expect(new Simulation(def).state.shrine).toBeNull();
    expect(new Simulation(flatMap(), { config: { rules: { shrines: 1 } } }).state.shrine).toBeNull();
  });

  it('survive snapshots in the middle of a pulse, and the rules survive the wire', () => {
    const t = setup([0, 1, 1]);
    t.run(7);
    const copy = new Simulation(def, { config: readConfig(writeConfig(t.sim.config)) });
    expect(copy.config).toEqual(t.sim.config);
    copy.restore(t.sim.snapshot());
    expect(copy.state.shrine).toEqual(t.shrine);
    for (let i = 0; i < 150; i++) {
      copy.step();
      t.run(1);
      expect(copy.hash()).toBe(t.sim.hash());
    }
    const data = writeState(t.sim.state);
    expect(() => readState(data.subarray(0, data.length - 1))).toThrow();
  });
});

describe('late deaths', () => {
  it('cost more time the longer the round goes on, up to a limit', () => {
    const wait = (tick: number): number => {
      const sim = new Simulation(flatMap(), { config: { player: { respawnTicks: 240 }, rules: { lateRespawnTicks: 360, lateAfterTicks: 1000 } } });
      sim.addPlayer(0);
      while (sim.tick < tick) sim.step();
      sim.state.projectiles.push({ owner: 9, spawnTick: 0, slot: 0, shot: 0, spell: 0, x: sim.getPlayer(0)!.x, y: sim.getPlayer(0)!.y, vx: 0, vy: 0, age: 0, rewind: 0, charged: 0, hits: [] });
      Object.assign(sim.getPlayer(0)!, { hp: 1 });
      sim.step();
      return sim.getPlayer(0)!.respawnTicks;
    };
    expect([wait(0), wait(499), wait(999), wait(1500)]).toEqual([240, 420, 600, 600]);
  });

  it('refuses rules that make no sense', () => {
    for (const rules of [{ shrinePulseTicks: 0 }, { lateAfterTicks: 0 }, { shrineGain: -1 }, { shrineFull: 0.5 }]) {
      expect(() => new Simulation(flatMap(), { config: { rules } })).toThrow();
    }
  });
});
