// @ts-check
/**
 * Makes the generated sounds: a recipe each, written to sounds/generated/<id>.wav.
 * To replace one with a recording, don't touch this: see sounds/README.md.
 * Output is deterministic, so running it again leaves git clean.
 *
 *   npm run sounds
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drive, filter, grains, hall, level, loop, mix, noise, rand, seedFrom, shape, tone, trim, wav } from './synth.mjs';

const outDir = fileURLToPath(new URL('../sounds/generated', import.meta.url));
const TAU = Math.PI * 2;

/** Air moving: noise through a band that glides. */
const whoosh = (/** @type {number} */ dur, /** @type {readonly [number, number]} */ band, q = 1.2, peak = 0.35) =>
  shape(filter(noise({ dur, env: { d: 99 } }), 'band', band, q), (t) => Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, t / dur), Math.log(0.5) / Math.log(peak))), 1.5));

/** Struck glass or metal: partials that don't line up, the high ones gone first. */
const bell = (/** @type {number} */ freq, /** @type {number} */ d, partials = [1, 2.76, 5.4, 8.93]) =>
  mix(...partials.map((p, i) => /** @type {const} */ ([tone({ dur: d * 5, freq: freq * p, env: { a: 0.001, d: d / (1 + i * 0.7) } }), 1 / (1 + i * 1.3)])));

/** A struck blade: two that are a little apart beat against each other, which makes it shimmer. */
const steel = (/** @type {number} */ freq, /** @type {number} */ d) => mix([bell(freq, d), 1], [bell(freq * 1.007, d * 0.9), 0.7]);

/** A deep hit: a sine that drops. */
const thump = (/** @type {number} */ from, /** @type {number} */ to, /** @type {number} */ d) => tone({ dur: d * 5, freq: [from, to], curve: 0.35, env: { a: 0.002, d } });

/** Notes one after the other. */
const notes = (/** @type {readonly number[]} */ freqs, /** @type {number} */ gap, /** @type {number} */ d) =>
  mix(...freqs.map((f, i) => /** @type {const} */ ([bell(f, d, [1, 2, 3.01]), 1, i * gap])));

const crackle = (/** @type {number} */ dur, /** @type {readonly [number, number]} */ rate, /** @type {number} */ lo, /** @type {number} */ hi) =>
  grains({ dur, rate, pop: () => filter(noise({ dur: 0.02, env: { a: 0.0003, d: 0.002 + rand() * 0.004 } }), 'band', lo + rand() * (hi - lo), 2) });

const shards = (/** @type {number} */ dur, /** @type {readonly [number, number]} */ rate) =>
  grains({ dur, rate, pop: () => tone({ dur: 0.12, freq: 2200 + rand() * 4500, env: { a: 0.0005, d: 0.008 + rand() * 0.025 } }) });

/** Uneven, the way fire and energy are, yet the same again after `dur`. */
const flutter = (/** @type {number} */ dur, /** @type {readonly number[]} */ cycles, /** @type {number} */ depth) =>
  (/** @type {number} */ t) => 1 - depth + depth * cycles.reduce((s, c, i) => s + 0.5 + 0.5 * Math.sin((TAU * c * t) / dur + i * 2.1), 0) / cycles.length;

/** @type {Record<string, () => Float32Array>} */
const RECIPES = {
  // Movement
  'jump': () => mix([whoosh(0.16, [500, 1300], 1, 0.25), 1], [tone({ dur: 0.12, freq: [190, 330], env: { a: 0.004, d: 0.035 } }), 0.35]),
  'land': () => mix([thump(130, 55, 0.035), 1], [filter(noise({ dur: 0.1, env: { a: 0.001, d: 0.018 } }), 'low', [1600, 400]), 0.9]),
  'dash': () => hall(mix([whoosh(0.34, [2600, 500], 0.9, 0.18), 1], [whoosh(0.4, [900, 260], 1.4, 0.25), 0.9], [tone({ dur: 0.3, freq: [620, 240], env: { a: 0.01, d: 0.07 } }), 0.12]), { wet: 0.2, tail: 0.35 }),
  'levitate': () => {
    const dur = 2.4, air = shape(filter(noise({ dur, env: { a: 0, d: 999 } }), 'band', 620, 1.6), flutter(2, [3, 7], 0.5));
    // Whole numbers of cycles in the two seconds that are left of it, so that the ends meet.
    const hum = mix([tone({ dur, freq: 110, env: { a: 0, d: 999 } }), 0.5], [tone({ dur, freq: 165.5, env: { a: 0, d: 999 } }), 0.35], [tone({ dur, freq: 221, env: { a: 0, d: 999 } }), 0.2]);
    return loop(mix([air, 1], [hum, 0.35]), 0.4);
  },
  'respawn': () => hall(mix([notes([392, 587.3, 784], 0.06, 0.12), 0.6], [whoosh(0.5, [400, 3200], 1.5, 0.6), 0.5]), { wet: 0.5, tail: 0.8 }),

  // Fireball
  'fireball-cast': () => drive(mix(
    [whoosh(0.3, [380, 1500], 0.9, 0.2), 1],
    [filter(noise({ dur: 0.3, env: { a: 0.004, d: 0.07 } }), 'low', [900, 300]), 1],
    [thump(210, 80, 0.045), 0.8],
    [crackle(0.28, [260, 40], 1200, 4200), 0.7],
  ), 1.6),
  'fireball-explode': () => hall(drive(mix(
    [thump(165, 38, 0.13), 1.5],
    [filter(noise({ dur: 0.9, env: { a: 0.001, d: 0.13 } }), 'low', [5200, 160], 0.7, 0.45), 1.7],
    [filter(noise({ dur: 0.05, env: { a: 0.0005, d: 0.008 } }), 'high', 1500), 0.7],
    [crackle(0.8, [240, 15], 700, 3600), 0.9, 0.05],
  ), 2.2), { wet: 0.28, tail: 0.7, damp: 0.6 }),

  // Icicles, and being frozen by them
  'icicle-cast': () => hall(mix([bell(1180, 0.05), 0.6], [shards(0.14, [130, 30]), 0.8], [whoosh(0.2, [5200, 1700], 1.6, 0.2), 0.7]), { wet: 0.3, tail: 0.4, damp: 0.2 }),
  'icicle-shatter': () => hall(mix(
    [filter(noise({ dur: 0.12, env: { a: 0.0005, d: 0.016 } }), 'high', 2400), 1],
    [shards(0.34, [280, 25]), 1], [bell(1750, 0.03), 0.5], [thump(260, 120, 0.02), 0.6],
  ), { wet: 0.25, tail: 0.35, damp: 0.2 }),
  'freeze': () => hall(mix([crackle(0.4, [90, 260], 2500, 7000), 1], [tone({ dur: 0.5, freq: [900, 2300], env: { a: 0.05, d: 0.12 }, vibrato: [23, 0.02] }), 0.16], [bell(1480, 0.1), 0.35, 0.18]), { wet: 0.4, tail: 0.6, damp: 0.2 }),

  // Slam
  'slam-fall': () => mix([whoosh(0.5, [380, 2400], 1.1, 0.7), 1], [tone({ dur: 0.45, freq: [420, 130], shape: 'triangle', env: { a: 0.03, d: 0.18 } }), 0.18]),
  'slam-land': () => hall(drive(mix(
    [thump(135, 30, 0.2), 1.8],
    [filter(noise({ dur: 0.6, env: { a: 0.001, d: 0.07 } }), 'low', [3000, 120], 0.8, 0.4), 1.4],
    [crackle(0.7, [130, 12], 250, 1500), 1.4, 0.06],
  ), 2.4), { wet: 0.35, tail: 0.9, damp: 0.6 }),

  // Slash
  'slash': () => hall(mix(
    [whoosh(0.24, [1100, 5200], 1.7, 0.32), 1], [whoosh(0.3, [3600, 900], 1.3, 0.3), 0.7, 0.07],
    [bell(1320, 0.05, [1, 1.51, 2.63]), 0.16, 0.06], [tone({ dur: 0.25, freq: [330, 130], shape: 'triangle', env: { a: 0.02, d: 0.06 } }), 0.2],
  ), { wet: 0.2, tail: 0.35, damp: 0.25 }),
  // Blade on blade: a hard clink that rings on, edges sliding off each other, and the air of the swing.
  'parry': () => hall(mix(
    [steel(1870, 0.2), 1], [steel(2790, 0.13), 0.55, 0.018],
    [filter(noise({ dur: 0.03, env: { a: 0.0003, d: 0.004 } }), 'high', 4500), 1.3],
    [filter(noise({ dur: 0.35, env: { a: 0.01, d: 0.07 } }), 'band', [3800, 9000], 5), 1.1, 0.01],
    [whoosh(0.42, [600, 4200], 1.1, 0.3), 1.1, 0.03], [thump(260, 95, 0.04), 0.6],
  ), { wet: 0.4, tail: 0.9, damp: 0.12 }),
  'stagger': () => mix([shape(tone({ dur: 0.35, freq: [240, 90], shape: 'saw', env: { a: 0.002, d: 0.1 } }), (t) => 0.4 + 0.6 * Math.abs(Math.sin(TAU * 19 * t))), 0.35], [thump(170, 70, 0.05), 0.9], [crackle(0.25, [260, 50], 2000, 5000), 0.5]),

  // Arcane Torrent
  'torrent': () => {
    const dur = 1.9, on = { a: 0, d: 999 };
    const air = shape(filter(noise({ dur, env: on }), 'band', 950, 0.8), flutter(1.5, [9, 14, 23], 0.75));
    const buzz = mix([tone({ dur, freq: 92, shape: 'saw', env: on }), 0.5], [tone({ dur, freq: 138.6666, shape: 'saw', env: on }), 0.35], [tone({ dur, freq: 184.6666, shape: 'saw', env: on }), 0.25]);
    return loop(mix([air, 1], [shape(filter(buzz, 'low', 900), flutter(1.5, [6, 11], 0.4)), 0.4], [shards(dur, [35, 35]), 0.14]), 0.4);
  },
  'torrent-charge': () => mix([tone({ dur: 0.26, freq: [180, 1100], shape: 'triangle', env: { a: 0.08, h: 0.11, d: 0.02 }, vibrato: [30, 0.03] }), 0.45], [whoosh(0.26, [700, 5000], 1.6, 0.8), 1]),
  'torrent-blast': () => hall(drive(mix(
    [thump(190, 42, 0.15), 1.5], [filter(noise({ dur: 0.8, env: { a: 0.001, d: 0.12 } }), 'band', [3800, 260], 0.6, 0.5), 1.8],
    [tone({ dur: 0.7, freq: [880, 130], shape: 'triangle', curve: 0.5, env: { a: 0.002, d: 0.14 }, vibrato: [27, 0.05] }), 0.45], [shards(0.6, [140, 10]), 0.3],
  ), 1.8), { wet: 0.4, tail: 1, damp: 0.35 }),

  // What happens to whom
  'hit-dealt': () => mix([bell(980, 0.022, [1, 2.02]), 1], [filter(noise({ dur: 0.03, env: { a: 0.0005, d: 0.005 } }), 'band', 2600, 1), 0.8], [thump(240, 140, 0.02), 0.6]),
  'hit-taken': () => drive(mix([thump(180, 62, 0.06), 1.2], [filter(noise({ dur: 0.18, env: { a: 0.001, d: 0.03 } }), 'low', [2400, 300]), 1.2]), 2),
  'blocked': () => hall(mix([bell(620, 0.07, [1, 1.47, 2.1]), 1], [thump(220, 150, 0.03), 0.5]), { wet: 0.25, tail: 0.4 }),
  'death': () => hall(mix(
    [tone({ dur: 0.7, freq: [420, 75], shape: 'triangle', curve: 0.7, env: { a: 0.004, h: 0.05, d: 0.16 }, vibrato: [11, 0.03] }), 0.6],
    [thump(150, 42, 0.12), 1.2], [filter(noise({ dur: 0.6, env: { a: 0.002, d: 0.1 } }), 'low', [3500, 200]), 0.9], [shards(0.5, [70, 10]), 0.3, 0.05],
  ), { wet: 0.35, tail: 0.8 }),
  'kill': () => hall(mix([notes([659.3, 987.8], 0.075, 0.14), 1], [thump(200, 80, 0.05), 0.5]), { wet: 0.35, tail: 0.7 }),

  // The match
  'shrine-open': () => hall(mix([notes([293.7, 440, 587.3], 0.13, 0.4), 1], [tone({ dur: 1.4, freq: 146.8, shape: 'triangle', env: { a: 0.2, d: 0.35 } }), 0.4]), { wet: 0.6, tail: 1.4 }),
  'shrine-claim': () => hall(mix([notes([392, 493.9, 587.3, 784], 0.08, 0.35), 1], [tone({ dur: 1.4, freq: 196, shape: 'triangle', env: { a: 0.05, d: 0.35 } }), 0.4]), { wet: 0.5, tail: 1.2 }),
  'shrine-lost': () => hall(mix([notes([392, 311.1, 261.6], 0.13, 0.3), 1], [tone({ dur: 1.3, freq: 130.8, shape: 'triangle', env: { a: 0.05, d: 0.3 } }), 0.5]), { wet: 0.5, tail: 1.1 }),
  'round-start': () => hall(mix([bell(196, 0.7, [1, 2, 2.4, 3, 4.2, 5.4]), 1], [thump(110, 55, 0.2), 0.8]), { wet: 0.5, tail: 1.5 }),
  'round-won': () => hall(mix([notes([523.3, 659.3, 784, 1046.5], 0.12, 0.45), 1], [tone({ dur: 2, freq: 261.6, shape: 'triangle', env: { a: 0.1, d: 0.5 } }), 0.4, 0.3]), { wet: 0.5, tail: 1.4 }),
  'round-over': () => hall(mix([notes([523.3, 392, 329.6], 0.18, 0.45), 1], [tone({ dur: 1.8, freq: 164.8, shape: 'triangle', env: { a: 0.1, d: 0.45 } }), 0.4, 0.3]), { wet: 0.5, tail: 1.4 }),
  'click': () => mix([tone({ dur: 0.08, freq: [1500, 1000], env: { a: 0.0008, d: 0.01 } }), 1], [filter(noise({ dur: 0.02, env: { a: 0.0003, d: 0.002 } }), 'high', 2500), 0.5]),
};

const LOOPS = new Set(['levitate', 'torrent']);

mkdirSync(outDir, { recursive: true });
let bytes = 0;
for (const [id, make] of Object.entries(RECIPES)) {
  seedFrom(id);
  const sound = make(), file = wav(LOOPS.has(id) ? level(sound) : trim(level(sound)));
  writeFileSync(join(outDir, `${id}.wav`), file);
  bytes += file.length;
}
console.log(`${Object.keys(RECIPES).length} sounds, ${Math.round(bytes / 1024)} KB`);
