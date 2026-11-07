import { TICK_RATE } from '@wiz/sim';

export interface StepperOptions {
  /** Milliseconds per sim tick. */
  readonly tickMs: number;
  /** Most ticks run in one frame before dropping time (avoids the spiral of death). */
  readonly maxStepsPerFrame: number;
  /** Longest frame delta accepted, e.g. after the tab was in the background. */
  readonly maxFrameMs: number;
}

export const DEFAULT_STEPPER: StepperOptions = { tickMs: 1000 / TICK_RATE, maxStepsPerFrame: 5, maxFrameMs: 250 };

/**
 * Turns variable frame times into a whole number of fixed sim ticks, plus
 * the leftover fraction used for render interpolation. Pure bookkeeping: it
 * doesn't run anything itself.
 */
export class FixedStepper {
  timeScale = 1;
  paused = false;
  private acc = 0;
  private pendingSteps = 0;

  constructor(readonly options: StepperOptions = DEFAULT_STEPPER) {}

  /** How many ticks to run for a frame that took `frameMs`. */
  advance(frameMs: number): number {
    if (this.pendingSteps > 0) {
      const n = this.pendingSteps;
      this.pendingSteps = 0;
      return n;
    }
    if (this.paused) return 0;
    const { tickMs, maxStepsPerFrame, maxFrameMs } = this.options;
    this.acc += Math.min(Math.max(frameMs, 0), maxFrameMs) * this.timeScale;
    const steps = Math.min(Math.floor(this.acc / tickMs), maxStepsPerFrame);
    this.acc -= steps * tickMs;
    if (this.acc >= tickMs) this.acc = 0; // too far behind: drop time rather than fall further behind
    return steps;
  }

  /** Runs exactly one tick on the next advance(), even while paused. */
  requestStep(): void {
    this.pendingSteps++;
  }

  /** Fraction of a tick elapsed since the last one, in [0, 1). 1 while paused (show the latest state). */
  get alpha(): number {
    return this.paused ? 1 : this.acc / this.options.tickMs;
  }

  reset(): void {
    this.acc = 0;
    this.pendingSteps = 0;
  }
}
