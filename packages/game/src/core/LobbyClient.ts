import { TICK_RATE, compileMap, hashConfig, readConfig, type MapDef } from '@wiz/sim';
import {
  PROTOCOL_VERSION, ProtocolError, decodeServer, encodeClient,
  type Channel, type ClientMessage, type Connection, type DraftOffer, type NextPhase, type RoomCommand, type RoomFormat, type RosterEntry, type ScoreRow, type ServerMessage,
  type SideScore, type Standing,
} from '@wiz/protocol';
import { ConnectionWatch } from './ConnectionWatch.js';
import { OnlineSession, type ServerLink, type SessionTuning } from './OnlineSession.js';

/** Longer than this between pumps means the page was frozen or hidden (it pumps at least every 100 ms otherwise). */
const STALL_MS = 150;
/** Pings answered before we trust the round trip time enough to average it, asked for in quick succession. */
const START_PONGS = 5;

export interface LobbyClientOptions {
  readonly connection: Connection;
  /** The pass for a lobby, from the main server. */
  readonly ticket: string;
  readonly name: string;
  readonly resolveMap: (id: string) => MapDef;
  readonly tuning?: SessionTuning;
  /** The round is over and the next will be on this map: a good time to load it. */
  readonly onNextMap?: (mapId: string) => void;
  /** A round can be shown: its session has everything it needs. Called again for every new round. */
  readonly onRound?: (session: OnlineSession) => void;
  /** No round is going on: we are in the room, or picking upgrades. Called each time we get there. */
  readonly onWaiting?: (mapId: string) => void;
  /** The connection is gone, for whatever reason but our own dispose(). */
  readonly onClosed?: (reason: string) => void;
}

export interface RoundResult {
  /** The player who won. Null for a draw, or when a side won. */
  readonly winner: string | null;
  /** The side that won, or -1. */
  readonly winnerSide: number;
  readonly next: NextPhase;
  readonly standings: readonly Standing[];
}

/** The room around a match. Who is in it is in the roster. */
export interface Room {
  readonly modeId: string;
  readonly mapId: string;
  readonly hostId: number;
  readonly format: RoomFormat;
}

/** The match that is going on, over all its rounds. */
export interface MatchState {
  readonly mapId: string;
  /** Rounds finished so far. */
  readonly played: number;
  /** What winning each round is worth. */
  readonly roundPoints: readonly number[];
  readonly over: boolean;
  /** Once it is over: the side that won, or -1. */
  readonly winner: number;
  /** Points in the match, best first. */
  readonly sides: readonly SideScore[];
}

/** A match that is over. */
export type MatchEnd = Omit<Extract<ServerMessage, { type: 'matchEnd' }>, 'type'>;

export interface Draft {
  /** Players who still have to pick. */
  readonly waiting: readonly number[];
  /** What we can pick from, until we are done. */
  readonly offer: DraftOffer | null;
  /** May take any upgrade besides, for testing. */
  readonly takeAny: boolean;
}

/**
 * Our place in a lobby on a game server. Owns the connection, which outlives
 * rounds: each round gets its own OnlineSession, and names, scores and
 * results are kept here because they aren't part of the simulation.
 */
export class LobbyClient implements ServerLink {
  phase: 'connecting' | 'joined' | 'closed' = 'connecting';
  closeReason = '';
  playerId = -1;
  /** The latest round. Not drawable until it is `ready`. */
  session: OnlineSession | null = null;
  /** Set between rounds. */
  result: RoundResult | null = null;
  /** Set while no match is going on, in a lobby that has a room. */
  room: Room | null = null;
  /** Set during a match of several rounds. */
  match: MatchState | null = null;
  /** Set while upgrades are being picked. */
  draft: Draft | null = null;
  /** Set after a match, until the player has seen enough of it (or the next one starts). */
  matchEnd: MatchEnd | null = null;
  roster: readonly RosterEntry[] = [];
  /** Team points, best first. Empty when there are no sides. */
  sides: readonly SideScore[] = [];
  modeId = '';
  readonly names = new Map<number, string>();
  rttMs = 0;
  bytesIn = 0;
  bytesOut = 0;

  private readonly conn: Connection;
  private readonly inbox: Uint8Array[] = [];
  private rows: readonly ScoreRow[] = [];
  /** Team points that win the round, or 0 when it goes by time. */
  pointsToWin = 0;
  private endTick = 0;
  private nextAt = 0;
  private helloAt = -1;
  private lastPingAt = -Infinity;
  private pingId = 0;
  private lastPumpAt = -1;
  private lastStallAt = -Infinity;
  private pongs = 0;
  private readonly watch = new ConnectionWatch();

  constructor(private readonly options: LobbyClientOptions) {
    this.conn = options.connection;
    this.conn.onMessage = (d) => this.inbox.push(d);
    this.conn.onClose = (reason) => this.closed(reason);
    this.send({ type: 'hello', protocol: PROTOCOL_VERSION, ticket: options.ticket, name: options.name }, 'reliable');
  }

  /** Scores of everyone in the lobby, best first: the final ones between rounds. */
  get standings(): readonly Standing[] {
    return this.result?.standings ?? this.rows.map((r) => ({ ...r, name: this.names.get(r.playerId) ?? '' }));
  }

  /** A round is being played right now. */
  get playing(): boolean {
    return this.session?.ready === true && !this.result && !this.room && !this.draft;
  }

  /** The connection is stalling, or was a moment ago. */
  get connectionTrouble(): boolean {
    return this.watch.trouble(this.lastPumpAt);
  }

  dismissMatchEnd(): void {
    this.matchEnd = null;
  }

  /** Asks for a change to the room, or picks an upgrade. If the server agrees, the new state of things follows. */
  command(command: RoomCommand): void {
    this.send({ type: 'command', command }, 'reliable');
  }

  /** Time left in the round, in showing its results, or to pick upgrades (ms). */
  timeLeft(now: number): number {
    if (this.result || this.draft) return Math.max(0, this.nextAt - now);
    return (Math.max(0, this.endTick - (this.session?.serverTick ?? 0)) * 1000) / TICK_RATE;
  }

  /**
   * Handles what has arrived. The session calls it every frame; call it on a
   * slow timer too, so messages don't pile up while nothing is drawn
   * (connecting, or the tab in the background). The first call starts the
   * clock on the handshake, so make it right after creating this.
   */
  pump(now: number): void {
    if (this.helloAt < 0) this.helloAt = now;
    const stalled = this.lastPumpAt >= 0 && now - this.lastPumpAt > STALL_MS;
    this.lastPumpAt = now;
    if (stalled) {
      this.lastStallAt = now;
      this.watch.froze(now);
    }
    if (this.inbox.length > 0) this.watch.heard(now);
    for (const data of this.inbox.splice(0)) {
      this.bytesIn += data.length;
      let m: ServerMessage;
      try {
        m = decodeServer(data);
      } catch (e) {
        if (e instanceof ProtocolError) continue;
        throw e;
      }
      if (this.phase === 'closed') return;
      this.handle(m, now, stalled);
    }
    if (stalled) this.session?.catchUp();
    this.watch.update(now, this.playing);
    if (this.phase === 'joined' && now - this.lastPingAt > (this.pongs < START_PONGS ? 200 : 1000)) {
      this.lastPingAt = now;
      this.send({ type: 'ping', id: this.pingId++, time: now }, 'unreliable');
    }
  }

  send(m: ClientMessage, channel: Channel): void {
    if (!this.conn.open) return;
    const data = encodeClient(m);
    this.bytesOut += data.length;
    this.conn.send(data, channel);
  }

  /** Leaves the lobby. */
  dispose(): void {
    if (this.phase === 'closed') return;
    this.phase = 'closed'; // first, so onClosed isn't told
    this.closeReason = 'left';
    this.conn.close('client left');
  }

  private handle(m: ServerMessage, now: number, stalled: boolean): void {
    switch (m.type) {
      case 'welcome':
        if (m.protocol !== PROTOCOL_VERSION) return this.fail(`server protocol ${m.protocol}`);
        this.playerId = m.playerId;
        this.rttMs = now - this.helloAt;
        this.phase = 'joined';
        break;
      case 'roster':
        this.roster = m.players;
        this.names.clear();
        for (const p of m.players) this.names.set(p.id, p.name);
        break;
      case 'room': {
        const entered = this.room === null;
        this.room = m;
        this.result = this.match = this.draft = null;
        this.session?.freeze();
        if (entered) this.options.onWaiting?.(m.mapId);
        break;
      }
      case 'matchEnd':
        this.matchEnd = m;
        break;
      case 'match':
        this.room = this.matchEnd = null;
        this.modeId = m.modeId;
        this.match = m;
        break;
      case 'draft': {
        const entered = this.draft === null;
        this.draft = m;
        this.result = null;
        this.nextAt = now + m.msLeft;
        this.session?.freeze();
        if (entered && this.match) this.options.onWaiting?.(this.match.mapId);
        break;
      }
      case 'roundStart':
        this.startRound(m);
        break;
      case 'scores':
        if (m.round !== this.session?.round) return;
        this.rows = m.rows;
        this.sides = m.sides;
        break;
      case 'roundEnd':
        if (m.round !== this.session?.round) return;
        this.session.freeze();
        this.nextAt = now + m.nextMs;
        this.sides = m.sides;
        this.result = {
          winner: m.standings.find((s) => s.playerId === m.winner.playerId)?.name ?? null, winnerSide: m.winner.side, next: m.next, standings: m.standings,
        };
        this.options.onNextMap?.(m.nextMapId);
        break;
      case 'snapshot': {
        const s = this.session;
        if (!s || m.round !== s.round) return; // from the last round, or ahead of this one's roundStart
        const wasReady = s.ready;
        this.watch.inputs(now, m.tick, m.inputAck);
        s.receive(m, stalled);
        if (s.ready && !wasReady) this.options.onRound?.(s);
        break;
      }
      case 'pong': {
        const rtt = now - m.time;
        if (rtt < 0 || m.time < this.lastStallAt) return; // it would measure our freeze, not the network
        // The first replaces the handshake's rough estimate. Of the next few the lowest is closest to the truth:
        // start-up work only ever adds to it.
        if (this.pongs === 0) this.rttMs = rtt;
        else this.rttMs = this.pongs < START_PONGS ? Math.min(this.rttMs, rtt) : this.rttMs * 0.8 + rtt * 0.2;
        this.pongs++;
        break;
      }
      case 'reject':
        this.fail(m.reason);
        break;
    }
  }

  private startRound(m: Extract<ServerMessage, { type: 'roundStart' }>): void {
    let config, map;
    try {
      config = readConfig(m.config);
    } catch (e) {
      return this.fail(`bad config: ${String(e)}`);
    }
    if (hashConfig(config) !== m.configHash) return this.fail('config hash mismatch');
    try {
      map = compileMap(this.options.resolveMap(m.mapId));
    } catch {
      return this.fail(`unknown map ${m.mapId}`);
    }
    this.session = new OnlineSession({
      link: this, playerId: this.playerId, round: m.round, mapId: m.mapId, map, config, knownJitter: this.session?.stats.slackJitter ?? 0,
      ...(this.options.tuning ? { tuning: this.options.tuning } : {}),
    });
    this.endTick = m.endTick;
    this.pointsToWin = m.pointsToWin;
    this.modeId = m.modeId;
    this.rows = [];
    this.sides = [];
    this.result = this.room = this.draft = null;
  }

  private fail(reason: string): void {
    this.closed(reason);
    this.conn.close(reason);
  }

  private closed(reason: string): void {
    if (this.phase === 'closed') return;
    // The server says why before hanging up; that may still be waiting to be read.
    for (const data of this.inbox.splice(0)) {
      try {
        const m = decodeServer(data);
        if (m.type === 'reject') reason = m.reason;
      } catch {
        // Garbage at the end of a connection doesn't matter.
      }
    }
    this.phase = 'closed';
    this.closeReason = reason;
    this.session?.freeze();
    this.options.onClosed?.(reason);
  }
}
