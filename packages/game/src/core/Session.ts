import type { CompiledMap, InputFrame, PlayerConfig, SimEvent, SimState } from '@wiz/sim';

/**
 * Where the game state comes from. Everything above (input) and below
 * (rendering) talks to this interface only, so the same input and rendering
 * code serves every mode:
 *
 * - LocalSession: steps a Simulation directly (solo, local multiplayer).
 * - OnlineSession (later): steps a local Simulation as a prediction, sends the
 *   inputs to the server, and on each authoritative state restores it and
 *   re-applies the inputs the server hasn't seen yet.
 * - ReplaySession (later): feeds recorded inputs.
 */
export interface Session {
  readonly map: CompiledMap;
  readonly playerConfig: PlayerConfig;
  /** Player ids controlled on this machine, indexed by local slot. */
  readonly localPlayerIds: readonly number[];

  /** Runs one tick. `inputs[slot]` is the frame for localPlayerIds[slot]. */
  tick(inputs: readonly InputFrame[]): void;

  /** State to draw. Read-only, and only valid until the next tick(). */
  readonly current: Readonly<SimState>;
  /** State one tick before `current`, for interpolation. */
  readonly previous: Readonly<SimState>;

  /** Events since the last call, each delivered once even if a tick is re-simulated. */
  drainEvents(): SimEvent[];

  dispose(): void;
}
