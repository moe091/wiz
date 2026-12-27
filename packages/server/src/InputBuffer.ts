import { NEUTRAL_INPUT, type InputFrame } from '@wiz/sim';

/** Missing inputs in a row before we stop guessing: whatever was held is let go. */
const GIVE_UP = 30;

/**
 * One player's inputs keyed by tick. Inputs arrive redundantly, early, late
 * or out of order; the server takes exactly one per tick. A missing input
 * repeats the last one used (the most likely guess, and what the client's
 * prediction of remote players assumes too), but not for ever: someone whose
 * connection died would keep running.
 */
export class InputBuffer {
  private readonly frames = new Map<number, InputFrame>();
  private last: InputFrame = NEUTRAL_INPUT;
  /** Newest tick ever received, or -1. */
  newest = -1;
  received = 0;
  late = 0;
  missed = 0;
  /** Missing inputs in a row, up to now. */
  gap = 0;

  constructor(private readonly maxLead: number) {}

  /**
   * Stores frames[i] for firstTick + i. `now` is the next tick the server will
   * simulate: older frames are too late, frames beyond now + maxLead are refused.
   */
  add(firstTick: number, frames: readonly InputFrame[], now: number): void {
    for (let i = 0; i < frames.length; i++) {
      const t = firstTick + i;
      if (t < now) {
        if (t > this.newest) this.late++;
        continue;
      }
      if (t > now + this.maxLead) break;
      if (!this.frames.has(t)) {
        this.frames.set(t, frames[i]!);
        this.received++;
      }
    }
    this.newest = Math.max(this.newest, Math.min(firstTick + frames.length - 1, now + this.maxLead));
  }

  /** Input for `tick`, consuming it and everything older. */
  take(tick: number): InputFrame {
    const f = this.frames.get(tick);
    if (f) {
      this.last = f;
      this.gap = 0;
    } else {
      this.missed++;
      if (++this.gap >= GIVE_UP) this.last = NEUTRAL_INPUT;
    }
    for (const t of this.frames.keys()) if (t <= tick) this.frames.delete(t);
    return this.last;
  }
}
