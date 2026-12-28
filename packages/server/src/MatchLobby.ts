import { Rarity, TICK_RATE, UPGRADES } from '@wiz/sim';
import type { LobbyListing, RoomCommand } from '@wiz/protocol';
import type { ClientLink } from './ClientLink.js';
import { Drafts, type DraftRules } from './Drafts.js';
import type { GameMode } from './GameMode.js';
import { Lobby, type AfterRound, type Bot, type LobbyOptions, type Member, type PlayerSetup } from './Lobby.js';
import { MatchScore } from './MatchScore.js';
import { Room } from './Room.js';
import type { Level } from './Round.js';

/** The shape of a match. Starting guesses, see docs/GAME_MODE.md. */
export interface MatchRules extends DraftRules {
  /** What winning each round is worth: one entry per round. */
  readonly roundPoints: readonly number[];
  /** Time to pick upgrades before each round. */
  readonly draftTicks: number;
  /** Player score in the last round that earns one more option. */
  readonly scorePerOption: number;
}

export const MATCH_RULES: MatchRules = {
  roundPoints: [1, 1, 2, 2, 3], draftTicks: 30 * TICK_RATE, picks: 2, options: 3, maxOptions: 8, scorePerOption: 15,
  rarityWeights: { [Rarity.Common]: 60, [Rarity.Rare]: 25, [Rarity.Epic]: 12, [Rarity.Legendary]: 3 },
};

export interface MatchLobbySettings extends LobbyOptions {
  readonly mode: GameMode;
  readonly level: Level;
  readonly newBot: () => Bot;
  readonly rules?: Partial<MatchRules>;
  /** For testing: anybody whose name ends in "_dev" can take any upgrade during drafts. Names are not protected. */
  readonly devgod?: boolean;
}

/** With the number that tells apart two of the same name. */
const DEV_NAME = /_dev( \d+)?$/;

/** An abandoned match stays this long, so that someone who lost the connection finds it again. */
const ABANDONED_TICKS = 60 * TICK_RATE;
/** Once everybody has picked, the round starts after a moment to see what the last one was. */
const ALL_PICKED_TICKS = 2 * TICK_RATE;

/** What there is only while a match is going on. */
interface Match {
  readonly score: MatchScore;
  readonly drafts: Drafts;
  /** Ticks left to pick upgrades, or null outside of a draft. */
  draftLeft: number | null;
  /** Options each player has earned on top for the next draft. */
  extraOptions: ReadonlyMap<number, number>;
}

/**
 * A match among friends: a room in which people pick sides and add bots, the
 * match once the host starts it, then back to the room. Closes when everybody
 * has gone.
 *
 * A match is a number of rounds with a draft of upgrades before each. Its
 * rules are in Room (places), MatchScore and Drafts; this moves from one
 * phase to the next and tells everybody.
 *
 * During a match the places stay the same. A bot takes over from whoever
 * leaves, and whoever joins takes over a bot, build and all.
 */
export class MatchLobby extends Lobby {
  private readonly room = new Room();
  private readonly rules: MatchRules;
  private readonly random: { rng: number };
  /** Null while in the room. */
  private match: Match | null = null;
  private empty = 0;

  constructor(private readonly settings: MatchLobbySettings) {
    super(settings);
    this.rules = { ...MATCH_RULES, ...settings.rules };
    this.random = { rng: (settings.seed ?? 1) | 0 };
  }

  get listing(): LobbyListing {
    const { id, name, mode, level } = this.settings;
    return { id, name, modeId: mode.id, mapId: level.id, players: this.members.size, maxPlayers: this.room.capacity, private: true };
  }

  override get expired(): boolean {
    return this.empty > ABANDONED_TICKS;
  }

  override tick(): void {
    super.tick();
    this.empty = this.room.hostId < 0 ? this.empty + 1 : 0;
    const { match } = this;
    if (match && match.draftLeft !== null && --match.draftLeft <= 0) this.endDraft(match);
  }

  protected admit(link: ClientLink, name: string): Member | null {
    const side = this.room.freeSide();
    if (side >= 0) return this.seat(name, side, link, null);
    const bot = this.members.get(this.room.spareBot());
    if (!bot) return null;
    this.room.handOver(bot.id, false);
    return this.replace(bot, name, link, null);
  }

  protected override greet(m: Member): void {
    const { match } = this;
    if (!match) return this.sendRoom(m);
    this.sendScore(match, m);
    if (match.draftLeft !== null) this.sendDraft(match); // to everybody: they may have to wait for one more
  }

  protected release(m: Member): void {
    const { match } = this;
    if (!match) {
      this.room.leave(m.id);
      this.remove(m);
      this.sendRoom(); // there may be a new host
      return;
    }
    this.room.handOver(m.id, true);
    this.replace(m, this.botName(), null, this.settings.newBot());
    if (match.draftLeft !== null) {
      match.drafts.finish(m.id);
      this.draftChanged(match);
    }
  }

  protected override setupOf(id: number): PlayerSetup {
    return { side: this.room.sideOf(id), upgrades: this.match?.drafts.buildOf(id) ?? [] };
  }

  protected afterRound(): AfterRound {
    const { match, round } = this, { mode, level } = this.settings;
    if (!match || !round) return { next: 'room', mapId: level.id };
    const rows = round.ranked();
    match.score.finishRound(round.winner().side, round.sides(), rows);
    match.extraOptions = new Map(rows.map((row) => [row.playerId, Math.floor((mode.playerScore?.(row) ?? 0) / this.rules.scorePerOption)]));
    this.sendScore(match);
    return { next: match.score.over ? 'room' : 'draft', mapId: level.id };
  }

  protected proceed(): void {
    this.endRounds();
    if (this.match && !this.match.score.over) return this.beginDraft(this.match);
    if (this.match) this.sendEnd(this.match);
    this.match = null;
    this.broadcastRoster(); // builds are gone
    this.sendRoom();
  }

  protected override command(m: Member, c: RoomCommand): void {
    const { room, match } = this;
    if (c.kind === 'pick') {
      if (match?.drafts.pick(m.id, c.offer, c.option)) this.draftChanged(match);
      return;
    }
    if (c.kind === 'take') {
      if (match && match.draftLeft !== null && this.canTakeAny(m) && match.drafts.take(m.id, c.upgrade)) this.draftChanged(match);
      return;
    }
    if (match) return; // sent just before it started
    if (c.kind === 'side') return this.changed(room.move(m.id, c.side));
    if (m.id !== room.hostId) return;
    switch (c.kind) {
      case 'format':
        return this.changed(room.setFormat(c.format));
      case 'addBot':
        if (!room.isFree(c.side)) return;
        this.seat(this.botName(), c.side, null, this.settings.newBot());
        return this.changed([]);
      case 'removeBot':
        if (!room.isBot(c.playerId)) return;
        room.leave(c.playerId);
        return this.changed([c.playerId]);
      case 'start':
        if (room.canStart) this.startMatch();
        return;
    }
  }

  private canTakeAny(m: Member): boolean {
    return this.settings.devgod === true && !m.bot && DEV_NAME.test(m.name);
  }

  private startMatch(): void {
    const score = new MatchScore(this.rules.roundPoints);
    for (const id of this.members.keys()) score.enter(this.room.sideOf(id));
    this.match = { score, drafts: new Drafts(this.rules, UPGRADES, this.random), draftLeft: null, extraOptions: new Map() };
    this.beginDraft(this.match);
  }

  private beginDraft(match: Match): void {
    match.draftLeft = this.rules.draftTicks;
    match.drafts.begin([...this.members.keys()].map((id) => ({ id, extraOptions: match.extraOptions.get(id) ?? 0 })));
    for (const m of this.members.values()) if (m.bot) match.drafts.finish(m.id);
    this.sendScore(match);
    this.draftChanged(match);
  }

  /** Someone picked, came or went: tells everybody, and doesn't make them wait for nothing. */
  private draftChanged(match: Match): void {
    if (match.draftLeft !== null && match.drafts.waiting.length === 0) match.draftLeft = Math.min(match.draftLeft, ALL_PICKED_TICKS);
    this.broadcastRoster();
    this.sendDraft(match);
  }

  private endDraft(match: Match): void {
    for (const id of match.drafts.waiting) match.drafts.finish(id);
    match.draftLeft = null;
    this.broadcastRoster();
    const { mode, level } = this.settings;
    this.startRound({ ...mode, ...mode.forSideSize?.(this.room.largestSide) }, level);
  }

  private seat(name: string, side: number, link: ClientLink | null, bot: Bot | null): Member {
    return this.add(name, link, bot, (id) => {
      this.room.sit(id, side, bot !== null);
      this.match?.score.enter(side);
      this.match?.drafts.enter(id, this.match.draftLeft !== null);
    });
  }

  /** Lets everybody know after a change to the room. `gone` lost their place; null: nothing changed after all. */
  private changed(gone: readonly number[] | null): void {
    if (!gone) return;
    for (const id of gone) {
      const m = this.members.get(id);
      if (m) this.remove(m);
    }
    this.broadcastRoster();
    this.sendRoom();
  }

  /** To one member, or to all. */
  private sendRoom(to?: Member): void {
    const { mode, level } = this.settings, { hostId, format } = this.room;
    this.tell({ type: 'room', modeId: mode.id, mapId: level.id, hostId, format }, to);
  }

  /** To one member, or to all. */
  private sendScore({ score }: Match, to?: Member): void {
    const { mode, level } = this.settings, { played, roundPoints, over, winner, ranked } = score;
    this.tell({ type: 'match', modeId: mode.id, mapId: level.id, played, roundPoints, over, winner, sides: ranked }, to);
  }

  private sendEnd({ score }: Match): void {
    const { winner, roundPoints, rounds, ranked } = score;
    const standings = score.standings((a, b) => this.settings.mode.compare(a, b))
      .map((row) => ({ ...row, name: this.members.get(row.playerId)?.name ?? '', ...this.setupOf(row.playerId) }));
    this.tell({ type: 'matchEnd', winner, roundPoints, rounds, sides: ranked, standings });
  }

  /** Everybody gets their own offer. */
  private sendDraft({ drafts, draftLeft }: Match): void {
    const msLeft = Math.round(((draftLeft ?? 0) * 1000) / TICK_RATE), { waiting } = drafts;
    for (const m of this.members.values()) m.link?.send({ type: 'draft', msLeft, waiting, offer: drafts.offerFor(m.id), takeAny: this.canTakeAny(m) }, 'reliable');
  }
}
