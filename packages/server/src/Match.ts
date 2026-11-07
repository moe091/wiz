import {
  MAX_PLAYER_ID, Simulation, hashConfig, writeConfig,
  type InputFrame, type MapDef, type PlayerConfig,
} from '@wiz/sim';
import {
  PROTOCOL_VERSION, ProtocolError, decodeClient, encodeServer,
  type ClientMessage, type Connection, type ServerMessage,
} from '@wiz/protocol';
import { InputBuffer } from './InputBuffer.js';

export interface MatchOptions {
  readonly mapId: string;
  readonly map: MapDef;
  readonly config?: Partial<PlayerConfig>;
  readonly seed?: number;
  /** Ticks between snapshots: 1 = 60 Hz, 2 = 30 Hz. */
  readonly snapshotInterval?: number;
  readonly maxPlayers?: number;
  /** Furthest ahead of the server (ticks) a client's input may be. */
  readonly maxInputLead?: number;
  /** Messages per second allowed per connection before dropping. */
  readonly maxMessagesPerSecond?: number;
}

export type Bot = (tick: number) => InputFrame;

interface Client {
  readonly conn: Connection;
  id: number;
  name: string;
  inputs: InputBuffer;
  /** Earliness of the newest input batch, in ticks. */
  slack: number;
  /** Token bucket for rate limiting. */
  tokens: number;
  errors: number;
}

export interface MatchStats {
  tick: number;
  players: number;
  bytesOut: number;
  bytesIn: number;
  droppedMessages: number;
  protocolErrors: number;
}

const MAX_PROTOCOL_ERRORS = 10;

/**
 * Authoritative match. Runtime-agnostic: no sockets or timers. A host
 * (Node WebSocket server, the browser's simulated server, a test) hands it
 * Connections and calls tick() at 60 Hz.
 *
 * Tick T applies each player's input labelled T and produces the state for
 * T + 1, exactly like the client's prediction, so both sides agree on what
 * every tick number means.
 */
export class Match {
  readonly sim: Simulation;
  readonly stats: MatchStats = { tick: 0, players: 0, bytesOut: 0, bytesIn: 0, droppedMessages: 0, protocolErrors: 0 };
  private readonly clients = new Set<Client>();
  private readonly bots = new Map<number, Bot>();
  private readonly opts: Required<Omit<MatchOptions, 'config' | 'seed'>>;
  private readonly welcomeBase: Omit<Extract<ServerMessage, { type: 'welcome' }>, 'playerId'>;

  constructor(options: MatchOptions) {
    this.opts = {
      snapshotInterval: 1, maxPlayers: 16, maxInputLead: 120, maxMessagesPerSecond: 240, ...options,
    };
    if (this.opts.maxPlayers > MAX_PLAYER_ID + 1) throw new RangeError('too many players');
    this.sim = new Simulation(options.map, {
      config: { player: options.config ?? {} },
      ...(options.seed === undefined ? {} : { seed: options.seed }),
    });
    this.welcomeBase = {
      type: 'welcome',
      protocol: PROTOCOL_VERSION,
      mapId: options.mapId,
      snapshotInterval: this.opts.snapshotInterval,
      config: writeConfig(this.sim.config),
      configHash: hashConfig(this.sim.config),
    };
  }

  /** Next tick to simulate (= tick of the latest state). */
  get currentTick(): number {
    return this.sim.tick;
  }

  /** Takes ownership of a new connection. It joins once it says hello. */
  connect(conn: Connection): void {
    const c: Client = {
      conn, id: -1, name: '', inputs: new InputBuffer(this.opts.maxInputLead), slack: 0,
      tokens: this.opts.maxMessagesPerSecond, errors: 0,
    };
    this.clients.add(c);
    conn.onMessage = (data) => this.receive(c, data);
    conn.onClose = () => this.drop(c);
  }

  /** Server-side player driven by a function (testing, filling a lobby). */
  addBot(bot: Bot): number {
    const id = this.freeId();
    if (id < 0) throw new Error('match full');
    this.sim.addPlayer(id);
    this.bots.set(id, bot);
    return id;
  }

  /** Advances one tick and sends snapshots when due. */
  tick(): void {
    const t = this.sim.tick;
    for (const c of this.clients) {
      if (c.id >= 0) this.sim.setInput(c.id, c.inputs.take(t));
      c.tokens = Math.min(this.opts.maxMessagesPerSecond, c.tokens + this.opts.maxMessagesPerSecond / 60);
    }
    for (const [id, bot] of this.bots) this.sim.setInput(id, bot(t));
    this.sim.step();
    this.stats.tick = this.sim.tick;
    if (this.sim.tick % this.opts.snapshotInterval === 0) this.broadcastSnapshot();
  }

  /** Per-connection input stats, for diagnostics. */
  clientStats(): { id: number; name: string; slack: number; received: number; late: number; missed: number }[] {
    return [...this.clients].filter((c) => c.id >= 0).map((c) => ({
      id: c.id, name: c.name, slack: c.slack, received: c.inputs.received, late: c.inputs.late, missed: c.inputs.missed,
    }));
  }

  private receive(c: Client, data: Uint8Array): void {
    this.stats.bytesIn += data.length;
    if (c.tokens < 1) {
      this.stats.droppedMessages++;
      return;
    }
    c.tokens--;
    let m: ClientMessage;
    try {
      m = decodeClient(data);
    } catch (e) {
      if (!(e instanceof ProtocolError)) throw e;
      this.stats.protocolErrors++;
      if (++c.errors > MAX_PROTOCOL_ERRORS) c.conn.close('protocol errors');
      return;
    }
    switch (m.type) {
      case 'hello':
        this.join(c, m.protocol, m.name);
        break;
      case 'input':
        if (c.id < 0) return;
        c.inputs.add(m.firstTick, m.frames, this.sim.tick);
        c.slack = m.firstTick + m.frames.length - 1 - this.sim.tick;
        break;
      case 'ping':
        this.send(c, { type: 'pong', id: m.id, time: m.time, serverTick: this.sim.tick }, 'unreliable');
        break;
    }
  }

  private join(c: Client, protocol: number, name: string): void {
    if (c.id >= 0) return;
    if (protocol !== PROTOCOL_VERSION) return this.reject(c, `protocol ${protocol} != server ${PROTOCOL_VERSION}`);
    const id = this.freeId();
    if (id < 0) return this.reject(c, 'match full');
    c.id = id;
    c.name = name;
    this.sim.addPlayer(id);
    this.stats.players++;
    this.send(c, { ...this.welcomeBase, playerId: id }, 'reliable');
    // First snapshot reliably so the client can start without waiting.
    this.send(c, this.snapshotFor(c, this.sim.snapshot()), 'reliable');
  }

  private reject(c: Client, reason: string): void {
    this.send(c, { type: 'reject', reason }, 'reliable');
    c.conn.close(reason);
  }

  private drop(c: Client): void {
    if (!this.clients.delete(c)) return;
    if (c.id >= 0) {
      this.sim.removePlayer(c.id);
      this.stats.players--;
    }
  }

  private broadcastSnapshot(): void {
    const state = this.sim.snapshot();
    for (const c of this.clients) if (c.id >= 0) this.send(c, this.snapshotFor(c, state), 'unreliable');
  }

  private snapshotFor(c: Client, state: Int32Array): ServerMessage {
    return { type: 'snapshot', tick: this.sim.tick, inputAck: c.inputs.newest, inputSlack: c.slack, state };
  }

  private send(c: Client, m: ServerMessage, channel: 'reliable' | 'unreliable'): void {
    if (!c.conn.open) return;
    const bytes = encodeServer(m);
    this.stats.bytesOut += bytes.length;
    c.conn.send(bytes, channel);
  }

  private freeId(): number {
    const used = new Set(this.sim.state.players.map((p) => p.id));
    for (let id = 0; id < this.opts.maxPlayers; id++) if (!used.has(id)) return id;
    return -1;
  }
}
