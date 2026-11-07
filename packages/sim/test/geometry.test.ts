import { describe, expect, it } from 'vitest';
import { ONE, boxShape, convexShape, shapeContactBox, shapeOverlapsBox, type Contact } from '../src/index.js';

describe('convexShape', () => {
  it('rejects concave and degenerate polygons', () => {
    expect(() => convexShape([0, 0, 10, 0, 5, 2, 10, 10, 0, 10])).toThrow(/convex/);
    expect(() => convexShape([0, 0, 5, 0, 10, 0, 0, 10])).toThrow(/collinear/);
    expect(() => convexShape([0, 0, 1.5, 0, 0, 1])).toThrow(/integer/);
  });

  it('accepts both windings and flags boxes', () => {
    expect(convexShape([0, 0, 0, 10, 10, 10, 10, 0]).isBox).toBe(true);
    expect(convexShape([0, 0, 10, 0, 0, 10]).isBox).toBe(false);
  });
});

describe('shapeOverlapsBox', () => {
  const box = boxShape(0, 0, 100, 100);
  // Right triangle: hypotenuse from (0,100) to (100,0); solid below-right of it.
  const tri = convexShape([0, 100, 100, 0, 100, 100]);

  it('treats touching edges as not overlapping', () => {
    expect(shapeOverlapsBox(box, 0, 0, 100, 0, 150, 50)).toBe(false);
    expect(shapeOverlapsBox(box, 0, 0, 99, 0, 150, 50)).toBe(true);
    expect(shapeOverlapsBox(box, 0, 0, 0, -50, 50, 0)).toBe(false);
  });

  it('applies the translation offset', () => {
    expect(shapeOverlapsBox(box, 200, 0, 150, 0, 200, 50)).toBe(false);
    expect(shapeOverlapsBox(box, 200, 0, 150, 0, 201, 50)).toBe(true);
  });

  it('tests against the slope, not just the bounds', () => {
    // Box above the hypotenuse but inside the bounding box.
    expect(shapeOverlapsBox(tri, 0, 0, 10, 10, 30, 30)).toBe(false);
    // Box straddling the hypotenuse.
    expect(shapeOverlapsBox(tri, 0, 0, 40, 40, 60, 60)).toBe(true);
  });
});

describe('shapeContactBox', () => {
  const c: Contact = { nx: 0, ny: 0, depth: 0 };

  it('pushes up when resting slightly into a floor', () => {
    shapeContactBox(boxShape(0, 0, 100, 100), 0, 0, 10, -20, 30, 1, c);
    expect(c).toEqual({ nx: 0, ny: -ONE, depth: ONE });
  });

  it('prefers up on ties at a ledge corner', () => {
    shapeContactBox(boxShape(0, 0, 100, 100), 0, 0, 99, -20, 119, 1, c);
    expect(c.ny).toBe(-ONE);
  });

  it('returns the slope normal on a 45° face', () => {
    const tri = convexShape([0, 100, 100, 0, 100, 100]);
    shapeContactBox(tri, 0, 0, 40, 40, 60, 61, c);
    expect(c.nx).toBeLessThan(0);
    expect(c.ny).toBeLessThan(0);
    expect(Math.abs(c.nx + 46341)).toBeLessThan(40);
  });
});
