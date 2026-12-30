import { describe, expect, it } from 'vitest';
import { SUBPX, Simulation, compileMap, DEFAULT_PLAYER_CONFIG } from '@wiz/sim';
import { MAPS, getMap } from '@wiz/maps';
import { fighterBot, navGrid } from '../src/index.js';

const center = (s: { x: number; y: number }): [number, number] => [s.x / SUBPX + 10, s.y / SUBPX + 18];

describe('navigation', () => {
  it.each(MAPS.map((m) => [m.id, m] as const))('%s: there is a way between all places players appear in', (_id, m) => {
    const grid = navGrid(compileMap(m.def), DEFAULT_PLAYER_CONFIG);
    const cells = [...m.def.spawns, ...(m.def.starts ?? []).flat()].map((s) => grid.cellAt(...center(s)));
    for (const from of cells) {
      const { cost } = grid.routes(from);
      for (const to of cells) expect(cost[to], `${from} to ${to}`).toBeGreaterThanOrEqual(0);
    }
  });

  it('sees through doors and over open ground, but not through walls and floors', () => {
    const grid = navGrid(compileMap(getMap('sanctum').def), DEFAULT_PLAYER_CONFIG);
    expect(grid.sees(1300, 2040, 1650, 2010)).toBe(true); // keep door
    expect(grid.sees(1300, 1850, 1650, 1850)).toBe(false); // the wall above it
    expect(grid.sees(1900, 2050, 1900, 2450)).toBe(false); // the main floor
  });

  // Somebody standing still in a hard to reach place, and a bot that starts as far away as possible. It also
  // wanders about, so not every one is there in time: one of a few has to be.
  it.each([['cellar', 2, 1], ['temple', 4, 2], ['keep, second floor', 10, 3], ['balcony', 13, 8]] as const)('bots find somebody in the %s', (_name, there, start) => {
    const { def } = getMap('sanctum');
    const finds = (seed: number): boolean => {
      const sim = new Simulation({ ...def, spawns: [def.spawns[start]!, def.spawns[there]!] });
      sim.addPlayer(0);
      sim.addPlayer(1);
      const bot = fighterBot(seed, 'hard');
      for (let tick = 0; tick < 60 * 90 && sim.getPlayer(1)!.hp === 100; tick++) {
        sim.setInput(0, bot(sim, 0));
        sim.step();
      }
      return sim.getPlayer(1)!.hp < 100;
    };
    expect([1, 2, 3, 4, 5].some(finds)).toBe(true);
  });
});
