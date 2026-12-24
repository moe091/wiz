import { describe, expect, it } from 'vitest';
import { contains, exposedEdges, findPits, type Polygon } from '../src/render/deco/edges.js';
import { bakeLight, lightAt, occluder } from '../src/render/deco/light.js';

const box = (x: number, y: number, w: number, h: number): Polygon => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const length = (es: ReturnType<typeof exposedEdges>): number => es.reduce((s, e) => s + Math.hypot(e.x1 - e.x0, e.y1 - e.y0), 0);

describe('exposedEdges', () => {
  it('keeps the whole outline of a lone solid', () => {
    expect(length(exposedEdges(box(0, 0, 100, 40), []))).toBeCloseTo(280);
  });

  it('drops only the stretch a neighbour covers', () => {
    // A 40 wide block standing in the middle of a floor.
    const floor = box(0, 100, 200, 50), block = box(80, 60, 40, 40);
    const top = exposedEdges(floor, [block]).filter((e) => e.y0 === 100 && e.y1 === 100);
    expect(top.map((e) => [Math.min(e.x0, e.x1), Math.max(e.x0, e.x1)]).sort((a, b) => a[0]! - b[0]!)).toEqual([[0, 80], [120, 200]]);
    expect(exposedEdges(block, [floor]).some((e) => e.y0 === 100 && e.y1 === 100)).toBe(false);
  });

  it('works on slopes and either winding', () => {
    const ramp: Polygon = [[0, 100], [100, 0], [100, 100]];
    const wall = box(100, 0, 50, 100);
    const expected = 100 + Math.hypot(100, 100); // bottom and slope, not the side against the wall
    expect(length(exposedEdges(ramp, [wall]))).toBeCloseTo(expected);
    expect(length(exposedEdges([...ramp].reverse(), [wall]))).toBeCloseTo(expected);
    expect(contains(ramp, 90, 50)).toBe(true);
    expect(contains(ramp, 10, 50)).toBe(false);
  });
});

describe('findPits', () => {
  it('finds a gap in the ground, measured to its lower rim', () => {
    const ground = [box(0, 400, 500, 400), box(700, 500, 500, 300), box(500, 700, 200, 100)];
    expect(findPits(ground)).toEqual([{ x0: 500, x1: 700, floor: 700, depth: 200 }]);
  });

  it('ignores shallow dips, whole rooms and ledges with one wall', () => {
    expect(findPits([box(0, 400, 500, 400), box(700, 400, 500, 400), box(500, 450, 200, 350)])).toEqual([]); // shallow
    expect(findPits([box(0, 0, 50, 800), box(50, 700, 2000, 100), box(2050, 0, 50, 800)])).toEqual([]); // a room
    expect(findPits([box(0, 0, 50, 800), box(50, 700, 200, 100)])).toEqual([]); // open on one side
  });
});

describe('light', () => {
  const area = { x: 0, y: 0, w: 800, h: 800 };
  const light = { x: 400, y: 100, radius: 600, strength: 1 };

  it('fades with distance and stops at its radius', () => {
    const open = occluder([], area);
    expect(lightAt(light, open, 400, 100)).toBe(1);
    expect(lightAt(light, open, 400, 200)).toBeGreaterThan(lightAt(light, open, 400, 400));
    expect(lightAt(light, open, 400, 700)).toBe(0);
  });

  it('casts shadows behind solids but lights their surface', () => {
    const wall = occluder([box(300, 300, 200, 200)], area);
    expect(lightAt(light, wall, 400, 306)).toBeGreaterThan(0.4);
    expect(lightAt(light, wall, 400, 560)).toBeLessThan(0.01 * lightAt(light, occluder([], area), 400, 560));
    expect(lightAt(light, wall, 100, 400)).toBe(lightAt(light, occluder([], area), 100, 400));
  });

  it('bakes the sum of all lights', () => {
    const open = occluder([], area);
    const one = bakeLight([light], open, area, 8), two = bakeLight([light, light], open, area, 8);
    expect([one.w, one.h]).toEqual([100, 100]);
    const i = 20 * 100 + 50;
    expect(one.values[i]).toBeGreaterThan(0);
    expect(two.values[i]).toBeCloseTo(one.values[i]! * 2);
  });
});
