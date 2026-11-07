import {
  Simulation, compileMap, copyState,
  type CompiledMap, type InputFrame, type MapDef, type PlayerConfig, type SimEvent, type SimState,
} from '@wiz/sim';
import { EventQueue } from './EventQueue.js';
import { buildRenderView, type RenderView } from './RenderView.js';
import type { Session } from './Session.js';

export interface LocalSessionOptions {
  readonly map: MapDef | CompiledMap;
  /** Number of players on this machine. They get ids 0..n-1. */
  readonly localPlayers: number;
  readonly seed?: number;
  readonly config?: Partial<PlayerConfig>;
}

/** Offline play: this machine is the authority and steps the sim directly. */
export class LocalSession implements Session {
  readonly localPlayerIds: readonly number[];
  readonly clockScale = 1;
  /** Compiled once and shared by every Simulation this session builds. */
  private readonly compiled: CompiledMap;
  private sim: Simulation;
  private readonly prev: SimState = { tick: 0, rng: 0, players: [] };
  private readonly events = new EventQueue();
  private overrides: Partial<PlayerConfig>;

  constructor(private readonly options: LocalSessionOptions) {
    if (!Number.isInteger(options.localPlayers) || options.localPlayers < 1) {
      throw new RangeError('localPlayers must be a positive integer');
    }
    this.localPlayerIds = Array.from({ length: options.localPlayers }, (_, i) => i);
    this.compiled = 'staticCount' in options.map ? options.map : compileMap(options.map);
    this.overrides = options.config ?? {};
    this.sim = this.build(this.overrides);
    this.reset();
  }

  get map(): CompiledMap {
    return this.compiled;
  }

  get playerConfig(): PlayerConfig {
    return this.sim.config.player;
  }

  get current(): Readonly<SimState> {
    return this.sim.state;
  }

  get previous(): Readonly<SimState> {
    return this.prev;
  }

  pump(): void {
    // Nothing external to process offline.
  }

  view(alpha: number): RenderView {
    return buildRenderView(this.compiled, this.playerConfig, this.localPlayerIds, this.prev, this.sim.state, alpha);
  }

  tick(inputs: readonly InputFrame[]): void {
    copyState(this.sim.state, this.prev);
    this.localPlayerIds.forEach((id, slot) => {
      const f = inputs[slot];
      if (f) this.sim.setInput(id, f);
    });
    this.events.push(this.sim.step());
    this.events.prune(this.sim.tick);
  }

  drainEvents(): SimEvent[] {
    return this.events.drain();
  }

  /** Back to tick 0 with fresh players. */
  reset(): void {
    this.sim = this.build(this.overrides);
    for (const id of this.localPlayerIds) this.sim.addPlayer(id);
    copyState(this.sim.state, this.prev);
    this.events.clear();
  }

  /**
   * Swaps the movement config while keeping the exact current state (debug
   * tuning). Online, config comes from the server and can't change mid-match.
   */
  reconfigure(overrides: Partial<PlayerConfig>): void {
    const next = this.build(overrides); // throws on invalid config, leaving the session untouched
    next.restore(this.sim.snapshot());
    this.sim = next;
    this.overrides = overrides;
  }

  hash(): number {
    return this.sim.hash();
  }

  dispose(): void {
    this.events.clear();
  }

  private build(config: Partial<PlayerConfig>): Simulation {
    return new Simulation(this.compiled, {
      config: { player: config },
      ...(this.options.seed === undefined ? {} : { seed: this.options.seed }),
    });
  }
}
