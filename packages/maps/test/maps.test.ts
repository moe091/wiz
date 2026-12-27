import { describe, expect, it } from 'vitest';
import { NEUTRAL_INPUT, SUBPX, Simulation, compileMap } from '@wiz/sim';
import { DEFAULT_MAP_ID, MAPS, getMap, lampBulb } from '../src/index.js';

describe('maps', () => {
  it.each(MAPS.map((m) => [m.id, m] as const))('%s compiles and has spawns', (_id, m) => {
    const compiled = compileMap(m.def);
    expect(compiled.solids.length).toBe(m.def.solids.length);
    expect(m.def.spawns.length).toBeGreaterThan(0);
  });

  it.each(MAPS.map((m) => [m.id, m] as const))('%s has spawns that are apart, on solid ground and safe to stand on', (_id, m) => {
    for (const s of m.def.spawns) {
      const near = m.def.spawns.filter((o) => Math.max(Math.abs(o.x - s.x), Math.abs(o.y - s.y)) < 400 * SUBPX);
      expect(near, `around ${s.x / SUBPX},${s.y / SUBPX}`).toEqual([s]);
      const sim = new Simulation({ ...m.def, spawns: [s] });
      sim.addPlayer(0);
      for (let t = 0; t < 1200; t++) {
        sim.setInput(0, NEUTRAL_INPUT);
        sim.step();
      }
      expect(sim.getPlayer(0)).toMatchObject({ x: s.x, y: s.y, grounded: 1, deaths: 0 });
    }
  });

  it.each(MAPS.map((m) => [m.id, m] as const))('%s has its lamps attached to something, with the light in open air', (_id, m) => {
    const solids = compileMap(m.def).solids.filter((s) => !s.path);
    const solidAt = (x: number, y: number): boolean =>
      solids.some(({ shape: { verts: v } }) => {
        const sides = Array.from({ length: v.length / 2 }, (_, i) => {
          const [ax, ay] = [v[i * 2]! / SUBPX, v[i * 2 + 1]! / SUBPX];
          const j = ((i + 1) * 2) % v.length;
          return (v[j]! / SUBPX - ax) * (y - ay) - (v[j + 1]! / SUBPX - ay) * (x - ax);
        });
        return sides.every((c) => c >= 0) || sides.every((c) => c <= 0);
      });
    for (const l of m.lamps) {
      expect(solidAt(l.x, l.y + (l.kind === 'post' ? 1 : -1)), `lamp at ${l.x},${l.y}`).toBe(true);
      const b = lampBulb(l);
      expect(solidAt(b.x, b.y), `light at ${b.x},${b.y}`).toBe(false);
    }
  });

  it('has unique ids', () => {
    expect(new Set(MAPS.map((m) => m.id)).size).toBe(MAPS.length);
    expect(getMap(DEFAULT_MAP_ID).name).toBe('Sanctum');
    expect(() => getMap('nope')).toThrow();
  });
});
