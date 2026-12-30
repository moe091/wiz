// @ts-check
/**
 * A small synthesizer for scripts/make-sounds.mjs. Everything works on mono
 * Float32Arrays and takes seconds and Hz. Deterministic: noise is seeded.
 */
import { Buffer } from 'node:buffer';

export const RATE = 44100;
const TAU = Math.PI * 2;

/** @typedef {Float32Array} Sound */
/** A value that glides from the first to the second over the sound, evenly to the ear. @typedef {number | readonly [number, number]} Glide */
/** Seconds to rise and hold, then how fast it dies away (seconds to a third). @typedef {{ a?: number, h?: number, d?: number }} Env */

let seed = 1;
/** Call before each sound, so that changing one leaves the others as they were. @param {string} name */
export function seedFrom(name) {
  seed = 2166136261;
  for (const c of name) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619) >>> 0;
}
export function rand() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}

const samples = (/** @type {number} */ s) => Math.max(1, Math.round(s * RATE));
/** @param {Glide} g @param {number} k 0..1 */
const at = (g, k) => (typeof g === 'number' ? g : g[0] * Math.pow(g[1] / g[0], k));

/** @param {Env} e @param {number} t */
function envelope({ a = 0.002, h = 0, d = 0.1 }, t) {
  if (t < a) return t / a;
  return t < a + h ? 1 : Math.exp(-(t - a - h) / d);
}

/** @type {Record<string, (phase: number) => number>} */
const SHAPES = {
  sine: (p) => Math.sin(TAU * p),
  triangle: (p) => 1 - 4 * Math.abs((p % 1) - 0.5),
  saw: (p) => 2 * (p % 1) - 1,
};

/**
 * One oscillator. `curve` below 1 does most of the glide at the start.
 * @param {{ dur: number, freq: Glide, shape?: string, env?: Env, curve?: number, vibrato?: readonly [hz: number, depth: number] }} o
 * @returns {Sound}
 */
export function tone({ dur, freq, shape = 'sine', env = {}, curve = 1, vibrato = [0, 0] }) {
  const out = new Float32Array(samples(dur)), wave = SHAPES[shape];
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    out[i] = wave(phase) * envelope(env, t);
    phase += (at(freq, Math.pow(i / out.length, curve)) * (1 + vibrato[1] * Math.sin(TAU * vibrato[0] * t))) / RATE;
  }
  return out;
}

/** White noise. @param {{ dur: number, env?: Env }} o @returns {Sound} */
export function noise({ dur, env = {} }) {
  const out = new Float32Array(samples(dur));
  for (let i = 0; i < out.length; i++) out[i] = (rand() * 2 - 1) * envelope(env, i / RATE);
  return out;
}

/**
 * Separate little pops, as from embers or breaking ice.
 * @param {{ dur: number, rate: Glide, pop: () => Sound }} o rate: how many a second
 * @returns {Sound}
 */
export function grains({ dur, rate, pop }) {
  const out = new Float32Array(samples(dur));
  for (let i = 0; i < out.length; i++) {
    if (rand() * RATE >= at(rate, i / out.length)) continue;
    const p = pop(), g = 0.3 + 0.7 * rand();
    for (let j = 0; j < p.length && i + j < out.length; j++) out[i + j] += p[j] * g;
  }
  return out;
}

/**
 * State variable filter whose cutoff can glide.
 * @param {Sound} x @param {'low' | 'band' | 'high'} kind @param {Glide} cutoff @param {number} [q] @param {number} [curve]
 * @returns {Sound}
 */
export function filter(x, kind, cutoff, q = 0.7, curve = 1) {
  const out = new Float32Array(x.length), k = 1 / q;
  let s1 = 0, s2 = 0;
  for (let i = 0; i < x.length; i++) {
    const g = Math.tan(Math.PI * Math.min(0.45, at(cutoff, Math.pow(i / x.length, curve)) / RATE));
    const high = (x[i] - (g + k) * s1 - s2) / (1 + g * (g + k)), band = g * high + s1, low = g * band + s2;
    s1 = g * high + band;
    s2 = g * band + low;
    out[i] = kind === 'low' ? low : kind === 'high' ? high : band * k;
  }
  return out;
}

/** Multiplies by a function of time (seconds). @param {Sound} x @param {(t: number) => number} f @returns {Sound} */
export const shape = (x, f) => x.map((v, i) => v * f(i / RATE));

/** Warmth, or dirt. @param {Sound} x @param {number} amount @returns {Sound} */
export const drive = (x, amount) => x.map((v) => Math.tanh(v * amount) / Math.tanh(amount));

/** Layers sounds. @param {...readonly [sound: Sound, gain: number, delay?: number]} parts @returns {Sound} */
export function mix(...parts) {
  const out = new Float32Array(Math.max(...parts.map(([s, , delay = 0]) => s.length + samples(delay))));
  for (const [s, gain, delay = 0] of parts) {
    const from = delay === 0 ? 0 : samples(delay);
    for (let i = 0; i < s.length; i++) out[from + i] += s[i] * gain;
  }
  return out;
}

/** The hall around it. @param {Sound} x @param {{ wet: number, tail: number, damp?: number }} o tail: seconds until it is quiet @returns {Sound} */
export function hall(x, { wet, tail, damp = 0.45 }) {
  const out = new Float32Array(x.length + samples(tail)), sum = new Float32Array(out.length);
  for (const ms of [29.7, 37.1, 41.1, 43.7]) {
    const line = new Float32Array(samples(ms / 1000)), back = Math.pow(0.001, ms / 1000 / tail);
    let low = 0;
    for (let i = 0, j = 0; i < out.length; i++, j = (j + 1) % line.length) {
      const y = line[j];
      low = y * (1 - damp) + low * damp;
      line[j] = (x[i] ?? 0) + low * back;
      sum[i] += y / 4;
    }
  }
  let y = sum;
  for (const ms of [5, 1.7]) {
    const line = new Float32Array(samples(ms / 1000)), next = new Float32Array(y.length);
    for (let i = 0, j = 0; i < y.length; i++, j = (j + 1) % line.length) {
      const z = line[j], v = y[i] + z * 0.7;
      next[i] = z - v * 0.7;
      line[j] = v;
    }
    y = next;
  }
  for (let i = 0; i < out.length; i++) out[i] = (x[i] ?? 0) + y[i] * wet;
  return out;
}

/** Makes the end run into the beginning; `overlap` seconds shorter. @param {Sound} x @param {number} overlap @returns {Sound} */
export function loop(x, overlap) {
  const n = samples(overlap), out = x.slice(0, x.length - n);
  for (let i = 0; i < n; i++) {
    const k = i / n; // equal power, as the two ends have nothing to do with each other
    out[i] = x[i] * Math.sqrt(k) + x[out.length + i] * Math.sqrt(1 - k);
  }
  return out;
}

const WINDOW = 0.05;
/** Equally loud at their loudest: how loud each is in the game is decided there. @param {Sound} x @returns {Sound} */
export function level(x, loudness = 0.22) {
  const n = samples(WINDOW);
  let sum = 0, most = 0;
  for (let i = 0; i < x.length; i++) {
    sum += x[i] ** 2 - (i >= n ? x[i - n] ** 2 : 0);
    most = Math.max(most, sum / n);
  }
  const gain = loudness / Math.sqrt(most);
  // Peaks above that bend rather than break.
  return x.map((v) => {
    const y = v * gain, a = Math.abs(y);
    return a < 0.6 ? y : Math.sign(y) * (0.6 + 0.35 * Math.tanh((a - 0.6) / 0.35));
  });
}

/** Cuts the silence at the end, without a click. @param {Sound} x @returns {Sound} */
export function trim(x) {
  let end = x.length;
  while (end > 1 && Math.abs(x[end - 1]) < 0.0015) end--;
  const out = x.slice(0, end), fade = Math.min(end, samples(0.01));
  for (let i = 0; i < fade; i++) out[end - 1 - i] *= i / fade;
  return out;
}

/** 16 bit mono WAV. @param {Sound} x */
export function wav(x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + x.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  return b;
}
