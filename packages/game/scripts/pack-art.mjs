// @ts-check
/**
 * Packs source art into texture atlases the game loads.
 *
 *   art/<category>/<asset>/<animation>/*.png  ->  public/assets/<category>/<asset>.png + .json
 *
 * Each animation folder's PNGs are frames in file-name order (numbers sort
 * numerically, so frame_9 comes before frame_10). Frames are named
 * "<animation>/<i>" from 0. An optional <asset>/pack.json sets
 * { "downscale": 2, "padding": 2, "outline": { "width": 3, "color": "#ffffff" } }
 * (outline is drawn after downscaling, in packed pixels). Output is deterministic, so re-running
 * without art changes leaves git clean.
 *
 *   npm run art
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import { PNG } from 'pngjs';
import { buildAtlas } from './pack-art-lib.mjs';

const gameDir = fileURLToPath(new URL('..', import.meta.url));
const artDir = join(gameDir, 'art');
const outDir = join(gameDir, 'public', 'assets');

const byName = (/** @type {string} */ a, /** @type {string} */ b) => a.localeCompare(b, 'en', { numeric: true });
const dirs = (/** @type {string} */ p) => readdirSync(p).filter((n) => statSync(join(p, n)).isDirectory()).sort(byName);
const pngs = (/** @type {string} */ p) => readdirSync(p).filter((n) => n.toLowerCase().endsWith('.png')).sort(byName);

/** @param {string} file */
function readPng(file) {
  const png = PNG.sync.read(readFileSync(file));
  return { width: png.width, height: png.height, data: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length) };
}

let packed = 0;
for (const category of dirs(artDir)) {
  for (const asset of dirs(join(artDir, category))) {
    const assetDir = join(artDir, category, asset);
    const animations = dirs(assetDir)
      .map((name) => ({ name, files: pngs(join(assetDir, name)) }))
      .filter((a) => a.files.length > 0)
      .map((a) => ({ name: a.name, frames: a.files.map((f) => readPng(join(assetDir, a.name, f))) }));
    if (animations.length === 0) continue;

    const configFile = join(assetDir, 'pack.json');
    let config = {};
    try {
      config = JSON.parse(readFileSync(configFile, 'utf8'));
    } catch (e) {
      if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'ENOENT') throw new Error(`${configFile}: ${e}`);
    }

    const { image, json, warnings } = buildAtlas(animations, { ...config, image: `${asset}.png` });
    const target = join(outDir, category);
    mkdirSync(target, { recursive: true });
    const png = new PNG({ width: image.width, height: image.height });
    png.data = Buffer.from(image.data.buffer, image.data.byteOffset, image.data.length);
    writeFileSync(join(target, `${asset}.png`), PNG.sync.write(png, { colorType: 6 }));
    writeFileSync(join(target, `${asset}.json`), `${JSON.stringify(json, null, 2)}\n`);

    const counts = animations.map((a) => `${a.name} ${a.frames.length}`).join(', ');
    console.log(`${relative(gameDir, assetDir)} -> ${relative(gameDir, join(target, asset))}.png ${image.width}×${image.height} (${counts})`);
    for (const w of warnings) console.warn(`  warning: ${w}`);
    packed++;
  }
}
if (packed === 0) console.log(`nothing to pack in ${artDir}`);
