import {
  Simulation, compileMap, copyState,
  type CompiledMap, type ConfigOverrides, type InputFrame, type MapDef, type PlayerConfig, type SimEvent, type SimState,
} from '@wiz/sim';
import { EventQueue } from './EventQueue.js';
import { buildRenderView, type RenderView } from './RenderView.js';
import type { Session } from './Session.js';

export interface LocalSessionOptions {
  readonly map: MapDef | CompiledMap;
  /** Number of players on this machine. They get ids 0..n-1. None: just the empty level. */
  readonly localPlayers: number;
  readonly seed?: number;
  readonly config?: ConfigOverrides;
}

/** Offline play: this machine is the authority and steps the sim directly. */
export class LocalSession implements Session {
  readonly localPlayerIds: readonly number[];
  readonly clockScale = 1;
  /** Compiled once and shared by every Simulation this session builds. */
  private readonly compiled: CompiledMap;
  private sim: Simulation;
  private readonly prev: SimState = { tick: 0, rng: 0, players: [], projectiles: [] };
  private readonly events = new EventQueue();
  private overrides: ConfigOverrides;

  constructor(private readonly options: LocalSessionOptions) {
    if (!Number.isInteger(options.localPlayers) || options.localPlayers < 0) {
      throw new RangeError('localPlayers must be a whole number');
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
    return buildRenderView(this.compiled, this.playerConfig, this.sim.config.spells, this.localPlayerIds, this.prev, this.sim.state, alpha);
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
   * Swaps the config (movement, spells) while keeping the exact current state (debug
   * tuning). Online, config comes from the server and can't change mid-match.
   */
  reconfigure(overrides: ConfigOverrides): void {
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

  private build(config: ConfigOverrides): Simulation {
    return new Simulation(this.compiled, {
      config,
      ...(this.options.seed === undefined ? {} : { seed: this.options.seed }),
    });
  }
}
