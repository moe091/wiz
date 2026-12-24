import { describe, expect, it } from 'vitest';
import { contains, exposedEdges, type Polygon } from '../src/render/deco/edges.js';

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
