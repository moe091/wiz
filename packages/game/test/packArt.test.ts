import { describe, expect, it } from 'vitest';
import { blank, buildAtlas, downscale, outline, packRects, parseColor, trimBounds, type Image } from '../scripts/pack-art-lib.mjs';

/** A w×h transparent image with an opaque rgb rectangle at r. */
function img(w: number, h: number, r?: { x: number; y: number; w: number; h: number }, rgb = [255, 0, 0]): Image {
  const im = blank(w, h);
  if (r) {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) im.data.set([rgb[0]!, rgb[1]!, rgb[2]!, 255], (y * w + x) * 4);
    }
  }
  return im;
}

const pixel = (im: Image, x: number, y: number): number[] => [...im.data.subarray((y * im.width + x) * 4, (y * im.width + x) * 4 + 4)];

describe('pack-art', () => {
  it('trims to the opaque pixels, and an empty frame to one pixel', () => {
    expect(trimBounds(img(10, 10, { x: 2, y: 3, w: 4, h: 5 }))).toEqual({ x: 2, y: 3, w: 4, h: 5 });
    expect(trimBounds(img(10, 10))).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('downscales with premultiplied alpha, so edges keep their colour', () => {
    // 2×2 block: one opaque red pixel, three transparent (black) ones.
    const small = downscale(img(4, 4, { x: 0, y: 0, w: 1, h: 1 }), 2);
    expect(small.width).toBe(2);
    expect(pixel(small, 0, 0)).toEqual([255, 0, 0, 64]); // red at quarter alpha, not darkened
    expect(pixel(small, 1, 1)).toEqual([0, 0, 0, 0]);
    expect(() => downscale(small, 1.5)).toThrow();
  });

  it('outlines opaque pixels in a colour, under the original', () => {
    const src = img(9, 9, { x: 4, y: 4, w: 1, h: 1 }, [0, 0, 0]);
    const out = outline(src, 2, parseColor('#ffffff'));
    expect(pixel(out, 4, 4)).toEqual([0, 0, 0, 255]); // original on top
    expect(pixel(out, 6, 4)).toEqual([255, 255, 255, 255]); // 2 px away: outline
    expect(pixel(out, 7, 4)).toEqual([0, 0, 0, 0]); // 3 px away: untouched
    expect(trimBounds(out)).toEqual({ x: 2, y: 2, w: 5, h: 5 });
    expect(() => parseColor('white')).toThrow();
  });

  it('packs rects without overlap, inside the sheet, with padding', () => {
    const sizes = [{ w: 50, h: 80 }, { w: 30, h: 20 }, { w: 60, h: 60 }, { w: 10, h: 90 }, { w: 40, h: 40 }];
    const { width, height, positions } = packRects(sizes, 2);
    const boxes = sizes.map((s, i) => ({ ...positions[i]!, ...s }));
    for (const [i, a] of boxes.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(2);
      expect(a.y).toBeGreaterThanOrEqual(2);
      expect(a.x + a.w + 2).toBeLessThanOrEqual(width);
      expect(a.y + a.h + 2).toBeLessThanOrEqual(height);
      for (const b of boxes.slice(i + 1)) {
        const apart = a.x + a.w + 2 <= b.x || b.x + b.w + 2 <= a.x || a.y + a.h + 2 <= b.y || b.y + b.h + 2 <= a.y;
        expect(apart).toBe(true);
      }
    }
    expect(() => packRects([{ w: 5000, h: 10 }], 2)).toThrow();
  });

  it('builds an atlas whose frames reproduce the source images', () => {
    const run = [img(16, 16, { x: 4, y: 2, w: 6, h: 12 }, [10, 20, 30]), img(16, 16, { x: 5, y: 3, w: 6, h: 12 }, [40, 50, 60])];
    const idle = [img(16, 16, { x: 0, y: 0, w: 16, h: 16 }, [70, 80, 90])];
    const { image, json, warnings } = buildAtlas([{ name: 'run', frames: run }, { name: 'idle', frames: idle }], { image: 'p.png' });
    expect(warnings).toEqual([]);
    expect(Object.keys(json.frames)).toEqual(['run/0', 'run/1', 'idle/0']);
    expect(json.meta.animations).toEqual({ run: 2, idle: 1 });
    expect(json.meta.image).toBe('p.png');

    const sources: Record<string, Image> = { 'run/0': run[0]!, 'run/1': run[1]!, 'idle/0': idle[0]! };
    for (const [name, f] of Object.entries(json.frames)) {
      const src = sources[name]!;
      expect(f.sourceSize).toEqual({ w: 16, h: 16 });
      expect(f.trimmed).toBe(name !== 'idle/0');
      // Every pixel of the source, put back through the frame's offsets, matches the atlas.
      for (let y = 0; y < src.height; y++) {
        for (let x = 0; x < src.width; x++) {
          const ax = x - f.spriteSourceSize.x, ay = y - f.spriteSourceSize.y;
          const inside = ax >= 0 && ay >= 0 && ax < f.frame.w && ay < f.frame.h;
          expect(inside ? pixel(image, f.frame.x + ax, f.frame.y + ay) : [0, 0, 0, 0]).toEqual(pixel(src, x, y));
        }
      }
    }
  });

  it('warns when frames differ in size', () => {
    const { warnings } = buildAtlas([{ name: 'a', frames: [img(8, 8, { x: 0, y: 0, w: 2, h: 2 }), img(10, 8, { x: 0, y: 0, w: 2, h: 2 })] }]);
    expect(warnings[0]).toMatch(/a\/1: 10×8/);
  });
});
