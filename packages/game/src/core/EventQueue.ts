import type { SimEvent } from '@wiz/sim';

/**
 * Collects sim events for presentation, dropping repeats. A rollback re-steps
 * ticks and the sim re-emits their events with the same tick, so anything
 * already delivered for (tick, type, player) is skipped.
 *
 * Not handled yet: events from a mispredicted tick that the corrected
 * re-simulation no longer produces. Online play will need to cancel those.
 */
export class EventQueue {
  private pending: SimEvent[] = [];
  /** Keys delivered per tick, kept for `memoryTicks` ticks. */
  private readonly seen = new Map<number, Set<string>>();

  constructor(private readonly memoryTicks = 120) {}

  push(events: readonly SimEvent[]): void {
    for (const e of events) {
      let keys = this.seen.get(e.tick);
      if (!keys) {
        keys = new Set();
        this.seen.set(e.tick, keys);
      }
      const key = `${e.type}:${e.player}`;
      if (keys.has(key)) continue;
      keys.add(key);
      this.pending.push(e);
    }
  }

  /** Forget ticks older than `tick - memoryTicks`. */
  prune(tick: number): void {
    for (const t of this.seen.keys()) if (t < tick - this.memoryTicks) this.seen.delete(t);
  }

  drain(): SimEvent[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  clear(): void {
    this.pending = [];
    this.seen.clear();
  }
}
