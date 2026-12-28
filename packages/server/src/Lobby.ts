import { MAX_PLAYER_ID, NO_SIDE, TICK_RATE, hashConfig, writeConfig, type Build, type InputFrame, type PlayerConfig, type Simulation } from '@wiz/sim';
import { MAX_NAME_LENGTH, PROTOCOL_VERSION, type ClientMessage, type LobbyListing, type NextPhase, type RoomCommand, type ServerMessage } from '@wiz/protocol';
import type { ClientLink } from './ClientLink.js';
import type { GameMode } from './GameMode.js';
import { InputBuffer } from './InputBuffer.js';
import { Round, type Level } from './Round.js';

/** What every kind of lobby can be given. */
export interface LobbyOptions {
  readonly id: string;
  readonly name: string;
  /** How long the results of a round stay up. */
  readonly intermissionTicks?: number;
  /** Ticks between snapshots: 1 = 60 Hz, 2 = 30 Hz. */
  readonly snapshotInterval?: number;
  /** Furthest ahead of the server (ticks) a client's input may be. */
  readonly maxInputLead?: number;
  readonly config?: Partial<PlayerConfig>;
  readonly seed?: number;
}

/** Decides player `id`'s input for the next tick. Must not change the simulation. */
export type Bot = (sim: Simulation, id: number) => InputFrame;

/** What a member brings into a round. */
export interface PlayerSetup {
  /** NO_SIDE when there are none. */
  readonly side: number;
  readonly upgrades: Build;
}
const NO_SETUP: PlayerSetup = { side: NO_SIDE, upgrades: [] };

/** What follows a round, and the map it will be on. */
export interface AfterRound {
  readonly next: NextPhase;
  readonly mapId: string;
}

export interface Member {
  readonly id: number;
  readonly name: string;
  /** Null for a bot. */
  readonly link: ClientLink | null;
  readonly bot: Bot | null;
  /** This round's inputs. */
  inputs: InputBuffer;
  /** Earliness of the newest input batch, in ticks. */
  slack: number;
}

/**
 * A connection can die without anyone telling us, so one that says nothing
 * for this long is gone. Someone who is connected but not playing (a hidden
 * tab sends no inputs) gets longer.
 */
const SILENT_TICKS = 10 * TICK_RATE;
const INACTIVE_TICKS = 60 * TICK_RATE;

/** Scores go out at most this often. */
const SCORE_INTERVAL = 15;

/**
 * A group of players who stay together while rounds come and go, so nobody
 * reconnects between them. This part knows about members, their connections
 * and how to run one round; the kinds of lobby decide who gets in, what
 * happens to the place of someone who leaves, and what comes after a round.
 *
 * Runtime-agnostic: no sockets, timers or environment. Its owner hands it
 * players and calls tick() at 60 Hz.
 *
 * Tick T applies each player's input labelled T and produces the state for
 * T + 1, exactly like the client's prediction, so both sides agree on what
 * every tick number means. Ticks start again at 0 each round.
 */
export abstract class Lobby {
  readonly id: string;
  /** The round being played, or whose results are showing. */
  round: Round | null = null;
  protected readonly members = new Map<number, Member>();
  protected readonly idLimit = MAX_PLAYER_ID + 1;
  private readonly opts: Required<Omit<LobbyOptions, 'config'>>;
  /** Set while the results are showing: how long that lasts, and the message that announced them. */
  private intermission: { ticksLeft: number; result: Extract<ServerMessage, { type: 'roundEnd' }> } | null = null;
  private nextId = 0;
  private lastNumber = 0;

  constructor(private readonly options: LobbyOptions) {
    this.opts = { intermissionTicks: 15 * TICK_RATE, snapshotInterval: 1, maxInputLead: 120, seed: 1, ...options };
    this.id = options.id;
  }

  abstract get listing(): LobbyListing;

  /** Nobody needs it any more: its owner should close it. */
  get expired(): boolean {
    return false;
  }

  /** Makes a newcomer a member, or returns null if there is no place. */
  protected abstract admit(link: ClientLink, name: string): Member | null;
  /** Decides what becomes of someone who has gone: remove() or replace(). */
  protected abstract release(m: Member): void;
  /** The round has just ended: counts it, and says what will follow. */
  protected abstract afterRound(): AfterRound;
  /** The results have been up long enough: do what afterRound() said. */
  protected abstract proceed(): void;

  /** Tells a newcomer what is going on besides the round. */
  protected greet?(m: Member): void;
  /** Handles a request, for lobbies that take any. */
  protected command?(m: Member, c: RoomCommand): void;
  /** A member's side and upgrades, for lobbies that have them. */
  protected setupOf?(id: number): PlayerSetup;

  /** Takes over a client that has said hello, or turns it away. */
  join(link: ClientLink, wantedName: string): void {
    const m = this.admit(link, this.uniqueName(wantedName));
    if (!m) return link.reject('lobby full');
    link.onMessage = (msg) => this.receive(m, msg);
    link.onClose = () => this.leave(m);
    link.send({ type: 'welcome', protocol: PROTOCOL_VERSION, playerId: m.id, snapshotInterval: this.opts.snapshotInterval }, 'reliable');
    this.broadcastRoster();
    this.greet?.(m);
    this.sendRound(m);
    if (this.intermission) {
      const nextMs = Math.round((this.intermission.ticksLeft * 1000) / TICK_RATE);
      link.send({ ...this.intermission.result, nextMs }, 'reliable');
    }
  }

  /** Advances one tick: a tick of the round, or of showing its results. */
  tick(): void {
    for (const m of [...this.members.values()]) {
      m.link?.tick();
      if (m.link && m.link.silence > SILENT_TICKS) m.link.close('connection lost');
      else if (m.link && m.inputs.gap > INACTIVE_TICKS) m.link.close('inactive for a minute');
    }
    if (this.intermission) {
      if (--this.intermission.ticksLeft <= 0) this.proceed();
      return;
    }
    const { round } = this;
    if (!round) return;
    const t = round.sim.tick;
    for (const m of this.members.values()) round.setInput(m.id, m.bot ? m.bot(round.sim, m.id) : m.inputs.take(t));
    round.step();
    if (round.sim.tick % this.opts.snapshotInterval === 0) this.broadcastSnapshot(round);
    if (round.over) return this.endRound(round);
    if (round.scoreboard.changed && round.sim.tick % SCORE_INTERVAL === 0) this.broadcastScores(round);
  }

  /** Disconnects everyone. */
  close(reason: string): void {
    const all = [...this.members.values()];
    this.members.clear(); // first, so nobody is told about the others going
    for (const m of all) m.link?.close(reason);
  }

  /** Per-player input stats, for diagnostics. */
  clientStats(): { id: number; name: string; slack: number; received: number; late: number; missed: number }[] {
    return [...this.members.values()].filter((m) => m.link).map((m) => ({
      id: m.id, name: m.name, slack: m.slack, received: m.inputs.received, late: m.inputs.late, missed: m.inputs.missed,
    }));
  }

  /** @param beforeRound given the new id before the member appears in the round being played */
  protected add(name: string, link: ClientLink | null, bot: Bot | null, beforeRound?: (id: number) => void): Member {
    const m: Member = { id: this.takeId(), name, link, bot, inputs: new InputBuffer(this.opts.maxInputLead), slack: 0 };
    beforeRound?.(m.id);
    this.members.set(m.id, m);
    this.round?.addPlayer(m.id, this.setup(m.id));
    return m;
  }

  /** Someone else takes a member's place, id and all: in the round only the hands on the controls change. */
  protected replace(old: Member, name: string, link: ClientLink | null, bot: Bot | null): Member {
    const m: Member = { id: old.id, name, link, bot, inputs: new InputBuffer(this.opts.maxInputLead), slack: 0 };
    this.members.set(m.id, m);
    return m;
  }

  protected remove(m: Member): void {
    if (this.members.get(m.id) !== m) return;
    this.members.delete(m.id);
    this.round?.removePlayer(m.id);
  }

  protected get nextNumber(): number {
    return (this.lastNumber % 0xffff) + 1; // u16 on the wire
  }

  protected startRound(mode: GameMode, level: Level): void {
    const number = (this.lastNumber = this.nextNumber);
    this.intermission = null;
    this.round = new Round({
      number, mode, level, seed: (this.opts.seed + number - 1) | 0, ...(this.options.config ? { config: this.options.config } : {}),
    });
    for (const m of this.members.values()) {
      m.inputs = new InputBuffer(this.opts.maxInputLead);
      m.slack = 0;
      this.round.addPlayer(m.id, this.setup(m.id));
    }
    for (const m of this.members.values()) this.sendRound(m);
  }

  /** Stops playing for now. */
  protected endRounds(): void {
    this.intermission = null;
    this.round = null;
  }

  protected broadcastRoster(): void {
    this.tell({
      type: 'roster', players: [...this.members.values()].map(({ id, name, bot }) => ({ id, name, bot: bot !== null, ...this.setup(id) })),
    });
  }

  /** To one member, or to all. */
  protected tell(msg: ServerMessage, to?: Member): void {
    for (const m of to ? [to] : this.members.values()) m.link?.send(msg, 'reliable');
  }

  /** "Bot 1", or the first number nobody has. */
  protected botName(): string {
    const taken = new Set([...this.members.values()].map((m) => m.name));
    let n = 1;
    while (taken.has(`Bot ${n}`)) n++;
    return `Bot ${n}`;
  }

  private setup(id: number): PlayerSetup {
    return this.setupOf?.(id) ?? NO_SETUP;
  }

  private leave(m: Member): void {
    if (this.members.get(m.id) !== m) return;
    this.release(m);
    this.broadcastRoster();
  }

  private receive(m: Member, msg: ClientMessage): void {
    const now = this.round?.sim.tick ?? 0;
    switch (msg.type) {
      case 'hello':
        break; // already in
      case 'input':
        if (msg.round !== this.round?.number || this.intermission) return;
        m.inputs.add(msg.firstTick, msg.frames, now);
        m.slack = msg.firstTick + msg.frames.length - 1 - now;
        break;
      case 'command':
        this.command?.(m, msg.command);
        break;
      case 'ping':
        m.link?.send({ type: 'pong', id: msg.id, time: msg.time, serverTick: now }, 'unreliable');
        break;
    }
  }

  private endRound(round: Round): void {
    const names = new Map([...this.members.values()].map((m) => [m.id, m.name]));
    const { intermissionTicks } = this.opts, { next, mapId } = this.afterRound();
    const result = {
      type: 'roundEnd', round: round.number, winner: round.winner(), next, nextMs: Math.round((intermissionTicks * 1000) / TICK_RATE), nextMapId: mapId,
      standings: round.ranked().map((s) => ({ ...s, name: names.get(s.playerId) ?? '' })), sides: round.sides(),
    } as const;
    this.intermission = { ticksLeft: intermissionTicks, result };
    this.tell(result);
  }

  /** Everything one player needs to start playing (or watching) the current round, if there is one. */
  private sendRound(m: Member): void {
    if (!m.link || !this.round) return;
    const { number, level, mode, endTick, sim } = this.round;
    m.link.send({
      type: 'roundStart', round: number, mapId: level.id, modeId: mode.id, endTick: endTick ?? 0, pointsToWin: mode.pointsToWin ?? 0,
      config: writeConfig(sim.config), configHash: hashConfig(sim.config),
    }, 'reliable');
    m.link.send({ type: 'scores', round: number, rows: this.round.ranked(), sides: this.round.sides() }, 'reliable');
    // First snapshot reliably so the client can start without waiting.
    m.link.send(this.snapshotFor(m, this.round, sim.snapshot()), 'reliable');
  }

  private broadcastSnapshot(round: Round): void {
    const state = round.sim.snapshot();
    for (const m of this.members.values()) m.link?.send(this.snapshotFor(m, round, state), 'unreliable');
  }

  private snapshotFor(m: Member, round: Round, state: Int32Array): ServerMessage {
    return { type: 'snapshot', round: round.number, tick: round.sim.tick, inputAck: m.inputs.newest, inputSlack: m.slack, state };
  }

  private broadcastScores(round: Round): void {
    round.scoreboard.changed = false;
    this.tell({ type: 'scores', round: round.number, rows: round.ranked(), sides: round.sides() });
  }

  /**
   * The next free id, going round all of them before reusing any: a
   * projectile outlives its caster's stay, and must not count for whoever
   * joins next.
   */
  private takeId(): number {
    while (this.members.has(this.nextId)) this.nextId = (this.nextId + 1) % this.idLimit;
    const id = this.nextId;
    this.nextId = (id + 1) % this.idLimit;
    return id;
  }

  /** Tells players with the same name apart: "moe", "moe 2". */
  private uniqueName(wanted: string): string {
    const base = wanted.trim() || 'Player';
    const taken = new Set([...this.members.values()].map((m) => m.name));
    let name = base;
    for (let n = 2; taken.has(name); n++) {
      const suffix = ` ${n}`;
      name = base.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix;
    }
    return name;
  }
}
