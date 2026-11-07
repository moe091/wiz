import type { InputFrame, SimEvent } from '@wiz/sim';
import { FixedStepper } from './FixedStepper.js';
import { buildRenderView, type RenderView } from './RenderView.js';
import type { Session } from './Session.js';

/**
 * Supplies one frame per local slot each tick. Implemented by the input
 * layer; core only knows this shape, so it never touches devices or the DOM.
 */
export interface InputProvider {
  sample(): readonly InputFrame[];
}

export interface LoopStats {
  /** Ticks run during the last frame. */
  ticks: number;
  /** Smoothed time per tick, in ms (session.tick, including input sampling). */
  tickMs: number;
  /** Frames sampled during the last tick, by local slot. */
  lastInputs: readonly InputFrame[];
}

export interface FrameResult {
  readonly view: RenderView;
  readonly events: readonly SimEvent[];
}

/**
 * Drives a session from frame callbacks: decides how many ticks to run,
 * samples input once per tick, then builds the view to draw. Framework-free;
 * the render layer calls frame() from its update hook.
 */
export class GameLoop {
  interpolate = true;
  readonly stats: LoopStats = { ticks: 0, tickMs: 0, lastInputs: [] };

  constructor(
    public session: Session,
    private readonly inputs: InputProvider,
    readonly stepper = new FixedStepper(),
    private readonly now: () => number = Date.now,
  ) {}

  frame(frameMs: number): FrameResult {
    const ticks = this.stepper.advance(frameMs);
    for (let i = 0; i < ticks; i++) {
      const t0 = this.now();
      const frames = this.inputs.sample();
      this.session.tick(frames);
      this.stats.lastInputs = frames;
      this.stats.tickMs = this.stats.tickMs * 0.95 + (this.now() - t0) * 0.05;
    }
    this.stats.ticks = ticks;
    const s = this.session;
    const alpha = this.interpolate ? this.stepper.alpha : 1;
    return {
      view: buildRenderView(s.map, s.playerConfig, s.localPlayerIds, s.previous, s.current, alpha),
      events: s.drainEvents(),
    };
  }
}
