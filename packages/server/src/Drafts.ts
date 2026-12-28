import { addToBuild, canTake, nextInt, sameGroup, type Build, type Rarity, type RngState, type UpgradeDef } from '@wiz/sim';

export interface DraftRules {
  /** Picks everybody makes in each draft. */
  readonly picks: number;
  /** Options to choose from at each pick, for everybody. */
  readonly options: number;
  /** Playing well adds more, up to this many. */
  readonly maxOptions: number;
  /** How likely an option is to be of each rarity, relative to the others. */
  readonly rarityWeights: Readonly<Record<Rarity, number>>;
}

/** What a player can choose from now. */
export interface Offer {
  /** Tells this offer from the one before, so that a click can't count for the wrong one. */
  readonly number: number;
  /** Upgrade ids: no two of them the same or replacing each other. */
  readonly options: readonly number[];
  /** Picks left in this draft, this one included. */
  readonly picksLeft: number;
}

interface Turn {
  picksLeft: number;
  readonly optionCount: number;
  number: number;
  options: readonly number[];
}

/** Offer numbers are 16 bits on the wire. */
const OFFER_NUMBERS = 0x10000;

/**
 * The upgrades of everybody in a match, and the drafts in which they pick
 * them. Rolls the options and checks each pick: a client only ever says which
 * of its options it wants. What goes with what is up to the catalogue. Knows players by id; whoever takes over an id
 * takes over the build.
 */
export class Drafts {
  private readonly builds = new Map<number, Build>();
  /** Those who still have to pick, while there is a draft. */
  private readonly turns = new Map<number, Turn>();
  private held = 0;
  private offers = 0;

  /** @param catalogue every upgrade there is, by id */
  constructor(private readonly rules: DraftRules, private readonly catalogue: readonly UpgradeDef[], private readonly random: RngState) {}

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
    for (let i = 0; i < (drafting ? this.held - 1 : this.held) * this.rules.picks; i++) this.giveAny(id);
    if (drafting) this.giveTurn(id, 0);
  }

  offerFor(id: number): Offer | null {
    const turn = this.turns.get(id);
    return turn ? { number: turn.number, options: turn.options, picksLeft: turn.picksLeft } : null;
  }

  /** @returns false if that isn't on offer to them (any more) */
  pick(id: number, offer: number, option: number): boolean {
    const turn = this.turns.get(id), upgrade = turn?.options[option];
    if (!turn || upgrade === undefined || offer !== turn.number) return false;
    this.give(id, upgrade);
    turn.picksLeft--;
    this.makeOffer(id, turn);
    return true;
  }

  /** Gives someone an upgrade of their choice that wasn't offered. @returns false if it would be no use to them */
  take(id: number, upgrade: number): boolean {
    if (!canTake(this.buildOf(id), upgrade, this.catalogue)) return false;
    this.give(id, upgrade);
    const turn = this.turns.get(id), build = this.buildOf(id);
    if (turn?.options.some((o) => !canTake(build, o, this.catalogue))) this.makeOffer(id, turn);
    return true;
  }

  /** Makes the picks someone has left for them, at random. */
  finish(id: number): void {
    for (let offer = this.offerFor(id); offer; offer = this.offerFor(id)) this.pick(id, offer.number, nextInt(this.random, offer.options.length));
  }

  private giveTurn(id: number, extraOptions: number): void {
    const { picks, options, maxOptions } = this.rules;
    const turn: Turn = { picksLeft: picks, optionCount: Math.min(options + Math.max(0, extraOptions), maxOptions), number: 0, options: [] };
    this.turns.set(id, turn);
    this.makeOffer(id, turn);
  }

  /** The next options of a turn. It ends without picks left, or anything left to pick. */
  private makeOffer(id: number, turn: Turn): void {
    turn.options = turn.picksLeft > 0 ? this.roll(this.buildOf(id), turn.optionCount) : [];
    // Never by what they have: that can stay as long as it was when one thing replaces another.
    turn.number = this.offers = (this.offers + 1) % OFFER_NUMBERS;
    if (turn.options.length === 0) this.turns.delete(id);
  }

  private give(id: number, upgrade: number): void {
    this.builds.set(id, addToBuild(this.buildOf(id), upgrade, this.catalogue));
  }

  private giveAny(id: number): void {
    const [upgrade] = this.roll(this.buildOf(id), 1);
    if (upgrade !== undefined) this.give(id, upgrade);
  }

  /** Up to `count` upgrades of use to this build. First the rarity is drawn, then one of the upgrades that have it. */
  private roll(build: Build, count: number): number[] {
    const { catalogue, random, rules } = this, out: number[] = [];
    let left = [...catalogue.keys()].filter((id) => canTake(build, id, catalogue));
    while (out.length < count && left.length > 0) {
      const rarities = [...new Set(left.map((id) => catalogue[id]!.rarity))].sort((a, b) => a - b);
      let at = nextInt(random, rarities.reduce<number>((sum, r) => sum + rules.rarityWeights[r], 0));
      const rarity = rarities.find((r) => (at -= rules.rarityWeights[r]) < 0);
      const among = left.filter((id) => catalogue[id]!.rarity === rarity), id = among[nextInt(random, among.length)]!;
      out.push(id);
      left = left.filter((other) => other !== id && !sameGroup(catalogue[other]!, catalogue[id]!));
    }
    return out;
  }
}
