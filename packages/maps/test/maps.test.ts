import { describe, expect, it } from 'vitest';
import { compileMap } from '@wiz/sim';
import { MAPS, getMap } from '../src/index.js';

describe('maps', () => {
  it.each(MAPS.map((m) => [m.id, m] as const))('%s compiles and has spawns', (_id, m) => {
    const compiled = compileMap(m.def);
    expect(compiled.solids.length).toBe(m.def.solids.length);
    expect(m.def.spawns.length).toBeGreaterThan(0);
  });

  it('has unique ids', () => {
    expect(new Set(MAPS.map((m) => m.id)).size).toBe(MAPS.length);
    expect(() => getMap('nope')).toThrow();
  });
});
