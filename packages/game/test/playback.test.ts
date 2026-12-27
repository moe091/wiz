import { describe, expect, it } from 'vitest';
import { PlaybackClock } from '../src/core/PlaybackClock.js';

const TICK = 1000 / 60;

/**
 * Runs a 60 fps client for `ms` against a server sending every tick.
 * @param arrival when the snapshot of a tick arrives (ms), or null if it is lost
 */
function play(ms: number, arrival: (tick: number, sentAt: number) => number | null) {
  const clock = new PlaybackClock(TICK);
  const frames: { now: number; time: number; newest: number }[] = [];
  let started = false;
  const arrivals = Array.from({ length: Math.ceil(ms / TICK) }, (_, t) => arrival(t, t * TICK));
  for (let now = 7; now < ms; now += TICK) {
    let newest = -1;
    arrivals.forEach((at, t) => { if (at !== null && at <= now) newest = Math.max(newest, t); });
    clock.advance(now, started ? newest : -1);
    if (!started && newest >= 0) {
      clock.reset(newest);
      started = true;
    }
    if (started) frames.push({ now, time: clock.time, newest });
  }
  const from = (t: number) => frames.filter((f) => f.now > t);
  return {
    frames,
    delay: (t: number) => from(t).reduce((n, f) => n + f.newest - f.time, 0) / from(t).length,
    dry: (t: number) => from(t).filter((f) => f.time > f.newest).length / from(t).length,
  };
}
/** Repeatable noise, 0..1. */
const noise = (t: number): number => ((t * 7919 + 13) % 101) / 101;

describe('PlaybackClock', () => {
  it('needs hardly any delay on a steady link, however long it is', () => {
    for (const ping of [5, 200]) {
      const p = play(10_000, (_, at) => at + ping);
      expect(p.delay(5000)).toBeLessThan(0.6);
      expect(p.dry(5000)).toBe(0);
    }
  });

  it('keeps more distance when snapshots come unevenly or get lost', () => {
    const uneven = play(15_000, (t, at) => at + 40 + noise(t) * 50);
    expect(uneven.delay(5000)).toBeGreaterThan(0.8);
    expect(uneven.dry(5000)).toBeLessThan(0.04);
    const lossy = play(15_000, (t, at) => (t % 20 === 0 ? null : at + 40));
    expect(lossy.delay(5000)).toBeGreaterThan(1);
    expect(lossy.dry(5000)).toBeLessThan(0.04);
  });

  it('adapts when the link gets worse and recovers after it gets better, never running backwards', () => {
    const p = play(20_000, (t, at) => at + 40 + (at > 6000 && at < 10_000 ? noise(t) * 60 : 0));
    const mean = (a: number, b: number) => {
      const f = p.frames.filter((x) => x.now > a && x.now < b);
      return f.reduce((n, x) => n + x.newest - x.time, 0) / f.length;
    };
    expect(mean(8000, 10_000)).toBeGreaterThan(mean(4000, 6000) + 0.5);
    expect(mean(16_000, 20_000)).toBeLessThan(0.6);
    p.frames.slice(1).forEach((f, i) => expect(f.time).toBeGreaterThanOrEqual(p.frames[i]!.time));
  });
});
