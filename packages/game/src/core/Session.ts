import type { CompiledMap, InputFrame, PlayerConfig, SimEvent } from '@wiz/sim';
import type { RenderView } from './RenderView.js';

/**
 * Where the game state comes from. Everything above (input) and below
 * (rendering) talks to this interface only, so the same input and rendering
 * code serves every mode:
 *
 * - LocalSession: steps a Simulation directly (solo, local multiplayer).
 * - OnlineSession: predicts with a local Simulation, sends inputs to the
 *   server, reconciles with its snapshots, interpolates remote players.
 * - ReplaySession (later): feeds recorded inputs.
 */
export interface Session {
  readonly map: CompiledMap;
  readonly playerConfig: PlayerConfig;
  /** Player ids controlled on this machine, indexed by local slot. */
  readonly localPlayerIds: readonly number[];
  /**
   * Rate multiplier the session wants for its ticks. 1 offline; online it
   * drifts slightly above or below 1 to keep inputs arriving just in time.
   */
  readonly clockScale: number;

  /** Called once per frame before any ticks: network I/O, timers. */
  pump(nowMs: number): void;
  /** Runs one tick. `inputs[slot]` is the frame for localPlayerIds[slot]. */
  tick(inputs: readonly InputFrame[]): void;
  /** What to draw, `alpha` of the way from the previous tick to the latest. */
  view(alpha: number): RenderView;
  /** Events since the last call, each delivered once even if a tick is re-simulated. */
  drainEvents(): SimEvent[];

  dispose(): void;
}
