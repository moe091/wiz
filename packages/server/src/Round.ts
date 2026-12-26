import { Simulation, type InputFrame, type MapDef, type PlayerConfig } from '@wiz/sim';
import type { ScoreRow } from '@wiz/protocol';
import type { GameMode } from './GameMode.js';
import { Scoreboard } from './Scoreboard.js';

/** A level as the server needs it. Every MapEntry is one. */
export interface Level {
  readonly id: string;
  readonly def: MapDef;
}

export interface RoundOptions {
  /** Distinguishes this round's messages from the previous one's. */
  readonly number: number;
  readonly level: Level;
  readonly mode: GameMode;
  readonly seed: number;
  readonly config?: Partial<PlayerConfig>;
}

/** One match from start to finish: a fresh authoritative simulation and its score. */
export class Round {
  readonly number: number;
  readonly level: Level;
  readonly mode: GameMode;
  readonly sim: Simulation;
  readonly scoreboard = new Scoreboard();

  constructor(o: RoundOptions) {
    this.number = o.number;
    this.level = o.level;
    this.mode = o.mode;
    this.sim = new Simulation(o.level.def, { seed: o.seed, config: { player: o.config ?? {} } });
  }

  get endTick(): number {
    return this.mode.roundTicks;
  }

  get over(): boolean {
    return this.sim.tick >= this.endTick || (this.mode.isDecided?.(this.ranked()) ?? false);
  }

  addPlayer(id: number): void {
    this.sim.addPlayer(id);
    this.scoreboard.add(id);
  }

  removePlayer(id: number): void {
    this.sim.removePlayer(id);
    this.scoreboard.remove(id);
  }

  setInput(id: number, input: InputFrame): void {
    this.sim.setInput(id, input);
  }

  step(): void {
    this.scoreboard.apply(this.sim.step());
  }

  ranked(): ScoreRow[] {
    return this.scoreboard.ranked((a, b) => this.mode.compare(a, b));
  }

  /** The best player, or -1 when the top is tied or nobody played. */
  winner(): number {
    const [first, second] = this.ranked();
    if (!first || (second && this.mode.compare(first, second) === 0)) return -1;
    return first.playerId;
  }
}
