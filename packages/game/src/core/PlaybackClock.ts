/** How much of the recent past decides the delay (ms). */
const WINDOW = 3000;
/** Share of frames that may run out of snapshots: covering the rarest hiccups would delay every frame. */
const TOLERANCE = 0.02;
/** Spare on top of what was needed (ticks). */
const MARGIN = 0.25;
/** Delay before anything has been measured (ticks). */
const START_DELAY = 3;
/** On a terrible link others stutter rather than being drawn even later than this (ticks). */
const MAX_DELAY = 8;

/**
 * The moment (in fractional server ticks) at which remote players are drawn.
 *
 * It has to stay behind the newest snapshot, or there is nothing to
 * interpolate towards; every tick further behind makes them older. So it
 * measures how old the newest snapshot gets before the next one arrives, and
 * stays just that far behind. That covers uneven arrival, lost snapshots and
 * the snapshot rate alike. Ping plays no part: a steady link needs little
 * delay however long it is.
 */
export class PlaybackClock {
  /** In ticks. */
  time = 0;
  /** Newest snapshot tick minus our own clock, once per frame. Higher: fresher. */
  private samples: { at: number; lead: number }[] = [];
  private lastNow = -1;

  constructor(private readonly tickMs: number) {}

  /** Starts over from the newest snapshot. */
  reset(newestTick: number): void {
    this.time = newestTick - START_DELAY;
    this.samples = this.lastNow < 0 ? [] : [{ at: this.lastNow, lead: this.time - this.lastNow / this.tickMs }];
  }

  /** Call once per frame, after taking in what has arrived. */
  advance(now: number, newestTick: number): void {
    const dt = this.lastNow < 0 ? 0 : Math.max(0, now - this.lastNow);
    this.lastNow = now;
    this.time += dt / this.tickMs;
    if (newestTick < 0) return;

    const local = now / this.tickMs;
    this.samples.push({ at: now, lead: newestTick - local });
    while (now - this.samples[0]!.at > WINDOW) this.samples.shift();
    const leads = this.samples.map((s) => s.lead).sort((a, b) => a - b);
    const stale = leads[Math.floor(leads.length * TOLERANCE)]!, usual = leads[leads.length >> 1]!;
    const err = local + Math.max(stale - MARGIN, usual - MAX_DELAY) - this.time;
    // Glide there, so nobody visibly speeds up or stops; jump if it is far.
    this.time += Math.abs(err) > 10 ? err : err * (1 - Math.pow(0.9, dt / this.tickMs));
  }
}
