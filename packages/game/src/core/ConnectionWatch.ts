/** Nothing from the server for this long (ms) during a round is more than jitter and a few lost packets: it sends 20 or more messages a second. */
const SILENCE = 400;
/** The same for our inputs, which the server then goes without (ticks). */
const INPUTS_LATE = 24;
/** Trouble is reported for at least this long (ms), so that a short stall can be noticed too. */
const HOLD = 2000;
/** After our own page froze, everything is late for a moment (ms), whatever the connection is like. */
const EXCUSED = 1000;

/**
 * Tells when the connection stalls badly enough for the player to feel it, in
 * either direction, so that they know what is going on. Only watches: nothing
 * in the netcode depends on it.
 */
export class ConnectionWatch {
  private heardAt = -Infinity;
  private frozeAt = -Infinity;
  private badUntil = -Infinity;

  /** The server sent something. */
  heard(now: number): void {
    this.heardAt = now;
  }

  /** The newest of our inputs the server had when it was at `tick` of the round. -1: none yet. */
  inputs(now: number, tick: number, newest: number): void {
    if (newest >= 0 && tick - newest > INPUTS_LATE) this.bad(now);
  }

  /** Our own page did nothing for a while. */
  froze(now: number): void {
    this.frozeAt = this.heardAt = now;
  }

  /** Call regularly. @param expecting whether the server should be sending snapshots */
  update(now: number, expecting: boolean): void {
    if (!expecting) this.heardAt = now;
    else if (now - this.heardAt > SILENCE) this.bad(now);
  }

  trouble(now: number): boolean {
    return now < this.badUntil;
  }

  private bad(now: number): void {
    if (now - this.frozeAt > EXCUSED) this.badUntil = now + HOLD;
  }
}
