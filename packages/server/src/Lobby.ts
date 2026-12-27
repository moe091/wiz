import { MAX_PLAYER_ID, TICK_RATE, hashConfig, writeConfig, type InputFrame, type PlayerConfig, type Simulation } from '@wiz/sim';
import { MAX_NAME_LENGTH, PROTOCOL_VERSION, type ClientMessage, type LobbyListing, type ServerMessage } from '@wiz/protocol';
import type { ClientLink } from './ClientLink.js';
import type { GameMode } from './GameMode.js';
import { InputBuffer } from './InputBuffer.js';
import { Round, type Level } from './Round.js';

export interface LobbySettings {
  readonly id: string;
  readonly name: string;
  readonly mode: GameMode;
  /** Played in turn, one per round. */
  readonly levels: readonly Level[];
  readonly maxPlayers?: number;
  /** Between rounds, showing the results. */
  readonly intermissionTicks?: number;
  /** Ticks between snapshots: 1 = 60 Hz, 2 = 30 Hz. */
  readonly snapshotInterval?: number;
  /** Furthest ahead of the server (ticks) a client's input may be. */
  readonly maxInputLead?: number;
  /** Bots make up the numbers while fewer than this many play. They come and go with the players; an empty lobby has none. */
  readonly fill?: { readonly players: number; readonly bot: () => Bot };
  readonly config?: Partial<PlayerConfig>;
  readonly seed?: number;
}

/** Decides player `id`'s input for the next tick. Must not change the simulation. */
export type Bot = (sim: Simulation, id: number) => InputFrame;

interface Member {
  readonly id: number;
  readonly name: string;
  /** Null for a bot. */
  readonly link: ClientLink | null;
  readonly bot: Bot | null;
  /** A bot that leaves when enough others play. */
  readonly filler: boolean;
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
 * A group of players playing one round after another. Stays while rounds
 * come and go, so nobody reconnects between them.
 *
 * Runtime-agnostic: no sockets, timers or environment. Its owner hands it
 * players and calls tick() at 60 Hz.
 *
 * Tick T applies each player's input labelled T and produces the state for
 * T + 1, exactly like the client's prediction, so both sides agree on what
 * every tick number means. Ticks start again at 0 each round.
 */
export class Lobby {
  readonly id: string;
  round: Round;
  private readonly opts: Required<Omit<LobbySettings, 'config' | 'fill'>>;
  private readonly members = new Map<number, Member>();
  /** Set while the results are showing: how long that lasts, and the message that announced them. */
  private intermission: { ticksLeft: number; result: Extract<ServerMessage, { type: 'roundEnd' }> } | null = null;
  private nextId = 0;

  constructor(private readonly settings: LobbySettings) {
    this.opts = {
      maxPlayers: 16, intermissionTicks: 15 * TICK_RATE, snapshotInterval: 1, maxInputLead: 120, seed: 1, ...settings,
    };
    if (this.opts.maxPlayers > MAX_PLAYER_ID + 1) throw new RangeError('too many players');
    if (this.opts.levels.length === 0) throw new RangeError('a lobby needs a level');
    this.id = settings.id;
    this.round = this.newRound(1);
  }

  get playing(): boolean {
    return this.intermission === null;
  }

  get listing(): LobbyListing {
    return {
      id: this.id, name: this.opts.name, modeId: this.opts.mode.id, mapId: this.round.level.id,
      players: this.members.size, maxPlayers: this.opts.maxPlayers,
    };
  }

  /** Takes over a client that has said hello, or turns it away. */
  join(link: ClientLink, wantedName: string): void {
    if (this.members.size >= this.opts.maxPlayers) return link.reject('lobby full');
    const m = this.add(this.uniqueName(wantedName), link);
    link.onMessage = (msg) => this.receive(m, msg);
    link.onClose = () => this.leave(m);
    link.send({ type: 'welcome', protocol: PROTOCOL_VERSION, playerId: m.id, snapshotInterval: this.opts.snapshotInterval }, 'reliable');
    this.fillUp();
    this.broadcastRoster();
    this.sendRound(m);
    if (this.intermission) {
      const nextRoundMs = Math.round((this.intermission.ticksLeft * 1000) / TICK_RATE);
      link.send({ ...this.intermission.result, nextRoundMs }, 'reliable');
    }
  }

  /** Adds a server-side player driven by a function. Stays, unlike those from the `fill` setting. */
  addBot(bot: Bot): number {
    if (this.members.size >= this.opts.maxPlayers) throw new Error('lobby full');
    const { id } = this.add(this.botName(), null, bot);
    this.broadcastRoster();
    return id;
  }

  /** Advances one tick: a tick of the round, or of the wait for the next one. */
  tick(): void {
    for (const m of [...this.members.values()]) {
      m.link?.tick();
      if (m.link && m.link.silence > SILENT_TICKS) m.link.close('connection lost');
      else if (m.link && m.inputs.gap > INACTIVE_TICKS) m.link.close('inactive for a minute');
    }
    if (this.intermission) {
      if (--this.intermission.ticksLeft <= 0) this.startRound();
      return;
    }
    const { round } = this;
    const t = round.sim.tick;
    for (const m of this.members.values()) round.setInput(m.id, m.bot ? m.bot(round.sim, m.id) : m.inputs.take(t));
    round.step();
    if (round.sim.tick % this.opts.snapshotInterval === 0) this.broadcastSnapshot();
    if (round.over) return this.endRound();
    if (round.scoreboard.changed && round.sim.tick % SCORE_INTERVAL === 0) this.broadcastScores();
  }

  /** Disconnects everyone. */
  close(reason: string): void {
    for (const m of [...this.members.values()]) m.link?.close(reason);
    this.members.clear();
  }

  /** Per-player input stats, for diagnostics. */
  clientStats(): { id: number; name: string; slack: number; received: number; late: number; missed: number }[] {
    return [...this.members.values()].filter((m) => m.link).map((m) => ({
      id: m.id, name: m.name, slack: m.slack, received: m.inputs.received, late: m.inputs.late, missed: m.inputs.missed,
    }));
  }

  private add(name: string, link: ClientLink | null, bot: Bot | null = null, filler = false): Member {
    const m: Member = { id: this.takeId(), name, link, bot, filler, inputs: new InputBuffer(this.opts.maxInputLead), slack: 0 };
    this.members.set(m.id, m);
    this.round.addPlayer(m.id);
    return m;
  }

  private leave(m: Member): void {
    if (!this.members.delete(m.id)) return;
    this.round.removePlayer(m.id);
    this.fillUp();
    this.broadcastRoster();
  }

  /** Adds or removes fillers until there are as many as needed. The newest go first. */
  private fillUp(): void {
    const { fill } = this.settings;
    if (!fill) return;
    const all = [...this.members.values()], fillers = all.filter((m) => m.filler);
    const played = all.some((m) => m.link);
    const wanted = played ? Math.max(0, Math.min(fill.players, this.opts.maxPlayers) - (all.length - fillers.length)) : 0;
    for (const m of fillers.splice(wanted)) {
      this.members.delete(m.id);
      this.round.removePlayer(m.id);
    }
    for (let i = fillers.length; i < wanted; i++) this.add(this.botName(), null, fill.bot(), true);
  }

  private receive(m: Member, msg: ClientMessage): void {
    const now = this.round.sim.tick;
    switch (msg.type) {
      case 'hello':
        break; // already in
      case 'input':
        if (msg.round !== this.round.number || !this.playing) return;
        m.inputs.add(msg.firstTick, msg.frames, now);
        m.slack = msg.firstTick + msg.frames.length - 1 - now;
        break;
      case 'ping':
        m.link?.send({ type: 'pong', id: msg.id, time: msg.time, serverTick: now }, 'unreliable');
        break;
    }
  }

  private levelOf(roundNumber: number): Level {
    return this.opts.levels[(roundNumber - 1) % this.opts.levels.length]!;
  }

  private get nextNumber(): number {
    return (this.round.number % 0xffff) + 1; // u16 on the wire
  }

  private newRound(number: number): Round {
    const { mode, seed } = this.opts;
    return new Round({
      number, mode, level: this.levelOf(number), seed: (seed + number - 1) | 0,
      ...(this.settings.config ? { config: this.settings.config } : {}),
    });
  }

  private startRound(): void {
    this.intermission = null;
    this.round = this.newRound(this.nextNumber);
    for (const m of this.members.values()) {
      m.inputs = new InputBuffer(this.opts.maxInputLead);
      m.slack = 0;
      this.round.addPlayer(m.id);
    }
    for (const m of this.members.values()) this.sendRound(m);
  }

  private endRound(): void {
    const { round } = this;
    const names = new Map([...this.members.values()].map((m) => [m.id, m.name]));
    const { intermissionTicks } = this.opts;
    const result = {
      type: 'roundEnd', round: round.number, winnerId: round.winner(),
      nextRoundMs: Math.round((intermissionTicks * 1000) / TICK_RATE),
      nextMapId: this.levelOf(this.nextNumber).id,
      standings: round.ranked().map((s) => ({ ...s, name: names.get(s.playerId) ?? '' })),
    } as const;
    this.intermission = { ticksLeft: intermissionTicks, result };
    this.broadcast(result);
  }

  /** Everything one player needs to start playing (or watching) the current round. */
  private sendRound(m: Member): void {
    if (!m.link) return;
    const { number, level, mode, endTick, sim } = this.round;
    m.link.send({
      type: 'roundStart', round: number, mapId: level.id, modeId: mode.id, endTick,
      config: writeConfig(sim.config), configHash: hashConfig(sim.config),
    }, 'reliable');
    m.link.send({ type: 'scores', round: number, rows: this.round.ranked() }, 'reliable');
    // First snapshot reliably so the client can start without waiting.
    m.link.send(this.snapshotFor(m, sim.snapshot()), 'reliable');
  }

  private broadcastSnapshot(): void {
    const state = this.round.sim.snapshot();
    for (const m of this.members.values()) m.link?.send(this.snapshotFor(m, state), 'unreliable');
  }

  private snapshotFor(m: Member, state: Int32Array): ServerMessage {
    return {
      type: 'snapshot', round: this.round.number, tick: this.round.sim.tick, inputAck: m.inputs.newest, inputSlack: m.slack, state,
    };
  }

  private broadcastScores(): void {
    this.round.scoreboard.changed = false;
    this.broadcast({ type: 'scores', round: this.round.number, rows: this.round.ranked() });
  }

  private broadcastRoster(): void {
    this.broadcast({ type: 'roster', players: [...this.members.values()].map(({ id, name }) => ({ id, name })) });
  }

  private broadcast(msg: ServerMessage): void {
    for (const m of this.members.values()) m.link?.send(msg, 'reliable');
  }

  /**
   * The next free id, going round all of them before reusing any: a
   * projectile outlives its caster's stay, and must not count for whoever
   * joins next.
   */
  private takeId(): number {
    while (this.members.has(this.nextId)) this.nextId = (this.nextId + 1) % (MAX_PLAYER_ID + 1);
    const id = this.nextId;
    this.nextId = (id + 1) % (MAX_PLAYER_ID + 1);
    return id;
  }

  /** "Bot 1", or the first number nobody has. */
  private botName(): string {
    const taken = new Set([...this.members.values()].map((m) => m.name));
    let n = 1;
    while (taken.has(`Bot ${n}`)) n++;
    return `Bot ${n}`;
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
