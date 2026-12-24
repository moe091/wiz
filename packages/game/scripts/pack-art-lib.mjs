// @ts-check
/**
 * Texture atlas packing: pure functions on RGBA images, no file system.
 * Used by pack-art.mjs and tested in test/packArt.test.ts.
 *
 * @typedef {{ width: number, height: number, data: Uint8Array }} Image  RGBA8, row-major
 * @typedef {{ x: number, y: number, w: number, h: number }} Rect
 */

/** @param {number} width @param {number} height @returns {Image} */
export function blank(width, height) {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

/**
 * Shrinks by an integer factor, averaging each factor×factor block with
 * premultiplied alpha (so transparent pixels don't darken the edges).
 * Leftover rows/columns that don't fill a block are dropped.
 * @param {Image} img @param {number} factor @returns {Image}
 */
export function downscale(img, factor) {
  if (!Number.isInteger(factor) || factor < 1) throw new RangeError(`downscale must be a positive integer, got ${factor}`);
  if (factor === 1) return img;
  const out = blank(Math.floor(img.width / factor), Math.floor(img.height / factor));
  const n = factor * factor;
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < factor; dy++) {
        let i = ((y * factor + dy) * img.width + x * factor) * 4;
        for (let dx = 0; dx < factor; dx++, i += 4) {
          const pa = img.data[i + 3];
          r += img.data[i] * pa;
          g += img.data[i + 1] * pa;
          b += img.data[i + 2] * pa;
          a += pa;
        }
      }
      const o = (y * out.width + x) * 4;
      if (a > 0) {
        out.data[o] = Math.round(r / a);
        out.data[o + 1] = Math.round(g / a);
        out.data[o + 2] = Math.round(b / a);
        out.data[o + 3] = Math.round(a / n);
      }
    }
  }
  return out;
}

/**
 * Draws a solid outline `width` px thick (round corners) around the opaque
 * parts, under the original image. For making dark line art readable on a
 * dark background. The image size stays the same, so leave room at the edges.
 * @param {Image} img @param {number} width @param {readonly number[]} rgb
 * @returns {Image}
 */
export function outline(img, width, rgb) {
  if (!Number.isInteger(width) || width < 0) throw new RangeError(`outline width must be a non-negative integer, got ${width}`);
  if (width === 0) return img;
  const { width: W, height: H, data } = img;
  /** @type {[number, number][]} */
  const disk = [];
  for (let dy = -width; dy <= width; dy++) for (let dx = -width; dx <= width; dx++) if (dx * dx + dy * dy <= width * width + width) disk.push([dx, dy]);
  const out = blank(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Outline alpha: the strongest alpha within the disk.
      let edge = 0;
      for (const [dx, dy] of disk) {
        const sx = x + dx, sy = y + dy;
        if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
        const a = data[(sy * W + sx) * 4 + 3];
        if (a > edge && (edge = a) === 255) break;
      }
      // Original "over" the outline colour.
      const i = (y * W + x) * 4, sa = data[i + 3] / 255, ea = edge / 255;
      const oa = sa + ea * (1 - sa);
      if (oa === 0) continue;
      for (let c = 0; c < 3; c++) out.data[i + c] = Math.round((data[i + c] * sa + rgb[c] * ea * (1 - sa)) / oa);
      out.data[i + 3] = Math.round(oa * 255);
    }
  }
  return out;
}

/** "#rrggbb" -> [r, g, b]. @param {string} hex @returns {number[]} */
export function parseColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new RangeError(`bad colour "${hex}", expected #rrggbb`);
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

/**
 * Smallest rectangle holding every non-transparent pixel. A fully
 * transparent image trims to its top-left pixel.
 * @param {Image} img @returns {Rect}
 */
export function trimBounds(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? { x: 0, y: 0, w: 1, h: 1 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Copies `r` of `src` into `dst` at (x, y). @param {Image} dst @param {Image} src @param {Rect} r @param {number} x @param {number} y */
export function blit(dst, src, r, x, y) {
  for (let row = 0; row < r.h; row++) {
    const from = ((r.y + row) * src.width + r.x) * 4;
    dst.data.set(src.data.subarray(from, from + r.w * 4), ((y + row) * dst.width + x) * 4);
  }
}

/**
 * Shelf packing: tallest first, left to right, wrapping into rows. Tries
 * power-of-two widths and keeps the squarest sheet (then the smallest).
 * @param {readonly { w: number, h: number }[]} sizes
 * @param {number} padding  transparent gap around each rect
 * @param {number} [maxSize]
 * @returns {{ width: number, height: number, positions: { x: number, y: number }[] }}
 */
export function packRects(sizes, padding, maxSize = 4096) {
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b].h - sizes[a].h || sizes[b].w - sizes[a].w || a - b);
  /** @type {{ width: number, height: number, positions: { x: number, y: number }[] } | null} */
  let best = null;
  for (let width = 64; width <= maxSize; width *= 2) {
    /** @type {{ x: number, y: number }[]} */
    const positions = new Array(sizes.length);
    let x = padding, y = padding, rowH = 0, fits = true;
    for (const i of order) {
      const { w, h } = sizes[i];
      if (w + 2 * padding > width) {
        fits = false;
        break;
      }
      if (x + w + padding > width) {
        x = padding;
        y += rowH + padding;
        rowH = 0;
      }
      positions[i] = { x, y };
      x += w + padding;
      rowH = Math.max(rowH, h);
    }
    const height = y + rowH + padding;
    if (!fits || height > maxSize) continue;
    // Smallest longest side first (GPU texture limits), then least area.
    const side = Math.max(width, height), bestSide = best ? Math.max(best.width, best.height) : Infinity;
    if (!best || side < bestSide || (side === bestSide && width * height < best.width * best.height)) {
      best = { width, height, positions };
    }
  }
  if (!best) throw new RangeError(`frames don't fit in a ${maxSize}×${maxSize} sheet`);
  return best;
}

/**
 * Builds one atlas from named animations. Frames are named "<animation>/<i>"
 * (i from 0, in the given order) and trimmed, with offsets recorded in the
 * Phaser/TexturePacker "JSON hash" format so trimmed frames still line up.
 *
 * @param {readonly { name: string, frames: readonly Image[] }[]} animations
 * @param {{ downscale?: number, padding?: number, image?: string, outline?: { width: number, color: string } }} [options]
 * @returns {{ image: Image, json: object, warnings: string[] }}
 */
export function buildAtlas(animations, options = {}) {
  const factor = options.downscale ?? 1, padding = options.padding ?? 2;
  const ring = options.outline ? { width: options.outline.width, rgb: parseColor(options.outline.color) } : null;
  /** @type {string[]} */
  const warnings = [];
  /** @type {{ name: string, img: Image, trim: Rect }[]} */
  const frames = [];
  let sourceW = -1, sourceH = -1;
  for (const anim of animations) {
    if (anim.frames.length === 0) warnings.push(`${anim.name}: no frames`);
    anim.frames.forEach((original, i) => {
      const small = downscale(original, factor);
      const img = ring ? outline(small, ring.width, ring.rgb) : small;
      if (sourceW < 0) [sourceW, sourceH] = [img.width, img.height];
      else if (img.width !== sourceW || img.height !== sourceH) {
        warnings.push(`${anim.name}/${i}: ${img.width}×${img.height}, others are ${sourceW}×${sourceH} (anchors may not line up)`);
      }
      frames.push({ name: `${anim.name}/${i}`, img, trim: trimBounds(img) });
    });
  }
  const layout = packRects(frames.map((f) => ({ w: f.trim.w, h: f.trim.h })), padding);
  const image = blank(layout.width, layout.height);
  /** @type {Record<string, object>} */
  const jsonFrames = {};
  frames.forEach((f, i) => {
    const { x, y } = layout.positions[i];
    blit(image, f.img, f.trim, x, y);
    const trimmed = f.trim.w !== f.img.width || f.trim.h !== f.img.height;
    jsonFrames[f.name] = {
      frame: { x, y, w: f.trim.w, h: f.trim.h },
      rotated: false,
      trimmed,
      spriteSourceSize: { x: f.trim.x, y: f.trim.y, w: f.trim.w, h: f.trim.h },
      sourceSize: { w: f.img.width, h: f.img.height },
    };
  });
  const json = {
    frames: jsonFrames,
    meta: {
      app: 'wiz pack-art',
      image: options.image ?? 'atlas.png',
      format: 'RGBA8888',
      size: { w: layout.width, h: layout.height },
      scale: '1',
      downscale: factor,
      outline: options.outline ?? null,
      animations: Object.fromEntries(animations.map((a) => [a.name, a.frames.length])),
    },
  };
  return { image, json, warnings };
}
