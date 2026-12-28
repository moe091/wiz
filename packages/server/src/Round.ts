import { NO_SIDE, Simulation, compileMap, type CompiledMap, type InputFrame, type MapDef, type PlayerConfig, type PlayerOptions } from '@wiz/sim';
import type { ScoreRow, SideScore, Winner } from '@wiz/protocol';
import type { GameMode, SideTotals } from './GameMode.js';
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

/** Compiled levels, shared by all rounds: they never change, and what bots work out about one is kept with it. */
const compiled = new WeakMap<MapDef, CompiledMap>();
function compiledMap(def: MapDef): CompiledMap {
  let map = compiled.get(def);
  if (!map) compiled.set(def, (map = compileMap(def)));
  return map;
}

/** One round from start to finish: a fresh authoritative simulation and its score. */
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
    this.sim = new Simulation(compiledMap(o.level.def), {
      seed: o.seed, config: { ...o.mode.config, player: { ...o.mode.config?.player, ...o.config } },
    });
  }

  /** Null without a time limit. */
  get endTick(): number | null {
    return this.mode.roundTicks;
  }

  get over(): boolean {
    const { endTick } = this, { pointsToWin = Infinity } = this.mode;
    if (endTick !== null && this.sim.tick >= endTick) return true;
    return (this.rankedSides()[0]?.points ?? 0) >= pointsToWin || (this.mode.isDecided?.(this.ranked()) ?? false);
  }

  addPlayer(id: number, setup: PlayerOptions = {}): void {
    this.sim.addPlayer(id, setup);
    this.scoreboard.add(id, setup.side ?? NO_SIDE);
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

  /** Team points, best first. Empty when the mode isn't played by sides. */
  sides(): SideScore[] {
    return this.rankedSides().map(({ side, points }) => ({ side, points }));
  }

  /** Nobody when the top is tied or nobody played. With equal points, more shrines and then more kills win. */
  winner(): Winner {
    if (this.mode.teamPoints) {
      const [first, second] = this.rankedSides();
      const tied = first && second && first.points === second.points && first.shrines === second.shrines && first.kills === second.kills;
      return { playerId: -1, side: first && !tied ? first.side : -1 };
    }
    return { playerId: this.bestPlayer(), side: -1 };
  }

  private rankedSides(): (SideScore & SideTotals)[] {
    const { teamPoints } = this.mode;
    if (!teamPoints) return [];
    return [...this.scoreboard.sides()]
      .map(([side, t]) => ({ ...t, side, points: teamPoints(t) }))
      .sort((a, b) => b.points - a.points || b.shrines - a.shrines || b.kills - a.kills || a.side - b.side);
  }

  /** -1 when the top is tied or nobody played. */
  private bestPlayer(): number {
    const [first, second] = this.ranked();
    if (!first || (second && this.mode.compare(first, second) === 0)) return -1;
    return first.playerId;
  }
}
