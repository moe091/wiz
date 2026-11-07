import { NEUTRAL_INPUT, type InputFrame } from '@wiz/sim';

/**
 * One player's inputs keyed by tick. Inputs arrive redundantly, early, late
 * or out of order; the server takes exactly one per tick. A missing input
 * repeats the last one used (the most likely guess, and what the client's
 * prediction of remote players assumes too).
 */
export class InputBuffer {
  private readonly frames = new Map<number, InputFrame>();
  private last: InputFrame = NEUTRAL_INPUT;
  /** Newest tick ever received, or -1. */
  newest = -1;
  received = 0;
  late = 0;
  missed = 0;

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
    if (f) this.last = f;
    else this.missed++;
    for (const t of this.frames.keys()) if (t <= tick) this.frames.delete(t);
    return this.last;
  }
}
