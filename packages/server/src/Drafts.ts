import { nextInt, type Build, type RngState } from '@wiz/sim';

export interface DraftRules {
  /** Picks everybody makes in each draft. */
  readonly picks: number;
  /** Options to choose from at each pick, for everybody. */
  readonly options: number;
  /** Playing well adds more, up to this many. */
  readonly maxOptions: number;
}

/** What a player can choose from now. */
export interface Offer {
  /** Tells this offer from the one before, so that a click can't count for the wrong one. */
  readonly number: number;
  /** Upgrade ids, all different. */
  readonly options: readonly number[];
  /** Picks left in this draft, this one included. */
  readonly picksLeft: number;
}

interface Turn {
  picksLeft: number;
  readonly optionCount: number;
  options: readonly number[];
}

/**
 * The upgrades of everybody in a match, and the drafts in which they pick
 * them. Rolls the options and checks each pick: a client only ever says which
 * of its options it wants. Knows players by id; whoever takes over an id
 * takes over the build.
 */
export class Drafts {
  private readonly builds = new Map<number, Build>();
  /** Those who still have to pick, while there is a draft. */
  private readonly turns = new Map<number, Turn>();
  private held = 0;

  /** @param upgradeCount how many upgrades there are: ids are 0 up to this */
  constructor(private readonly rules: DraftRules, private readonly upgradeCount: number, private readonly random: RngState) {}

  buildOf(id: number): Build {
    return this.builds.get(id) ?? [];
  }

  /** Players who still have to pick. */
  get waiting(): number[] {
    return [...this.turns.keys()];
  }

  /** Starts the next draft. `players`: everybody, with the options they have earned on top. */
  begin(players: Iterable<{ readonly id: number; readonly extraOptions: number }>): void {
    this.held++;
    this.turns.clear();
    for (const { id, extraOptions } of players) this.giveTurn(id, extraOptions);
  }

  /** Someone new gets what the others have had by now: random upgrades for past drafts, and a turn in this one if it is still on. */
  enter(id: number, drafting: boolean): void {
    this.builds.set(id, []);
    for (let i = 0; i < (drafting ? this.held - 1 : this.held) * this.rules.picks; i++) this.give(id, nextInt(this.random, this.upgradeCount));
    if (drafting) this.giveTurn(id, 0);
  }

  offerFor(id: number): Offer | null {
    const turn = this.turns.get(id);
    return turn ? { number: this.buildOf(id).length, options: turn.options, picksLeft: turn.picksLeft } : null;
  }

  /** @returns false if that isn't on offer to them (any more) */
  pick(id: number, offer: number, option: number): boolean {
    const turn = this.turns.get(id), upgrade = turn?.options[option];
    if (!turn || upgrade === undefined || offer !== this.buildOf(id).length) return false;
    this.give(id, upgrade);
    if (--turn.picksLeft > 0) turn.options = this.roll(turn.optionCount);
    else this.turns.delete(id);
    return true;
  }

  /** Makes the picks someone has left for them, at random. */
  finish(id: number): void {
    for (let offer = this.offerFor(id); offer; offer = this.offerFor(id)) this.pick(id, offer.number, nextInt(this.random, offer.options.length));
  }

  private giveTurn(id: number, extraOptions: number): void {
    const { picks, options, maxOptions } = this.rules;
    const optionCount = Math.min(options + Math.max(0, extraOptions), maxOptions, this.upgradeCount);
    this.turns.set(id, { picksLeft: picks, optionCount, options: this.roll(optionCount) });
  }

  private give(id: number, upgrade: number): void {
    this.builds.set(id, [...this.buildOf(id), upgrade]);
  }

  private roll(count: number): number[] {
    const left = Array.from({ length: this.upgradeCount }, (_, id) => id);
    return Array.from({ length: count }, () => left.splice(nextInt(this.random, left.length), 1)[0]!);
  }
}
