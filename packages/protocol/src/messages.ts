import { INPUT_BYTES, decodeInput, encodeInput, type InputFrame } from '@wiz/sim';
import { ByteReader, ByteWriter, ProtocolError } from './bytes.js';
import type { Channel } from './transport.js';

/**
 * Wire protocol. Designed for unreliable, unordered delivery from the start
 * (WebTransport datagrams later), even while running over WebSocket:
 * - inputs are sent redundantly in batches keyed by tick, so loss is absorbed;
 * - snapshots carry their tick and the receiver drops anything older;
 * - whatever is sent once (handshake, roster, scores, round start and end)
 *   uses the reliable channel;
 * - inputs and snapshots carry the round they belong to, because ticks start
 *   again at 0 every round.
 */
export const PROTOCOL_VERSION = 5;
export const MAX_MESSAGE_BYTES = 16 * 1024;
export const MAX_INPUT_BATCH = 16;
export const MAX_NAME_LENGTH = 16;
/** Room for a signed ticket later; the length is one byte on the wire. */
export const MAX_TICKET_LENGTH = 255;
/** The lobby that is always running. */
export const TEST_LOBBY_ID = 'test';
export const MAX_ID_LENGTH = 32;
export const MAX_REASON_LENGTH = 120;
/** Generous bound on snapshot/config payloads (ints). */
const MAX_INTS = 8192;
/** Rows in a roster or score table: every possible player id. */
const MAX_ROWS = 256;

const T = {
  Hello: 1,
  Input: 2,
  Ping: 3,
  Welcome: 64,
  Snapshot: 65,
  Pong: 66,
  Reject: 67,
  Roster: 68,
  RoundStart: 69,
  Scores: 70,
  RoundEnd: 71,
} as const;

const UNRELIABLE: ReadonlySet<number | undefined> = new Set([T.Input, T.Ping, T.Snapshot, T.Pong]);

/**
 * The channel a message is sent on, from its encoded bytes. Lets relays and
 * network simulators treat messages right without decoding them.
 */
export function channelOf(data: Uint8Array): Channel {
  return UNRELIABLE.has(data[0]) ? 'unreliable' : 'reliable';
}

/** One player's line on the scoreboard. */
export interface ScoreRow {
  readonly playerId: number;
  readonly kills: number;
  readonly deaths: number;
  readonly assists: number;
  /** Health taken from others. */
  readonly damage: number;
}

export interface RosterEntry {
  readonly id: number;
  readonly name: string;
}

/** A final score. Carries the name, so it still reads right after the player has left. */
export interface Standing extends ScoreRow {
  readonly name: string;
}

export type ClientMessage =
  | { readonly type: 'hello'; readonly protocol: number; readonly ticket: string; readonly name: string }
  | {
      readonly type: 'input';
      readonly round: number;
      /** Tick of frames[0]; frames[i] is for firstTick + i. */
      readonly firstTick: number;
      readonly frames: readonly InputFrame[];
    }
  | { readonly type: 'ping'; readonly id: number; readonly time: number };

export type ServerMessage =
  | {
      readonly type: 'welcome';
      readonly protocol: number;
      readonly playerId: number;
      /** Ticks between snapshots. */
      readonly snapshotInterval: number;
    }
  /** Everyone in the lobby. */
  | { readonly type: 'roster'; readonly players: readonly RosterEntry[] }
  /** A round to play (or, in an intermission, the one that just ended). A snapshot follows. */
  | {
      readonly type: 'roundStart';
      readonly round: number;
      readonly mapId: string;
      readonly modeId: string;
      /** The round is over when the sim reaches this tick. */
      readonly endTick: number;
      /** writeConfig() output; verify against configHash. */
      readonly config: Int32Array;
      readonly configHash: number;
    }
  /** Current scores, best first. */
  | { readonly type: 'scores'; readonly round: number; readonly rows: readonly ScoreRow[] }
  | {
      readonly type: 'roundEnd';
      readonly round: number;
      /** The winner's id, or -1 for a draw. */
      readonly winnerId: number;
      /** Time until the next round, from when this was sent. */
      readonly nextRoundMs: number;
      /** The next round's map, so clients can load it in the meantime. */
      readonly nextMapId: string;
      /** Final scores, best first. */
      readonly standings: readonly Standing[];
    }
  | {
      readonly type: 'snapshot';
      readonly round: number;
      readonly tick: number;
      /** Newest input tick the server has received from this client, or -1. */
      readonly inputAck: number;
      /**
       * How early (in ticks) this client's newest input arrived relative to
       * when the server needed it. Negative means late. The client speeds up
       * or slows down to keep this near its target.
       */
      readonly inputSlack: number;
      /** writeState() output. */
      readonly state: Int32Array;
    }
  | { readonly type: 'pong'; readonly id: number; readonly time: number; readonly serverTick: number }
  | { readonly type: 'reject'; readonly reason: string };

export function encodeClient(m: ClientMessage): Uint8Array {
  const w = new ByteWriter(64);
  switch (m.type) {
    case 'hello':
      w.u8(T.Hello).u16(m.protocol).ascii(m.ticket, MAX_TICKET_LENGTH).ascii(m.name, MAX_NAME_LENGTH);
      break;
    case 'input': {
      if (m.frames.length < 1 || m.frames.length > MAX_INPUT_BATCH) throw new ProtocolError('bad input batch size');
      w.u8(T.Input).u16(m.round).u32(m.firstTick).u8(m.frames.length);
      const b = new Uint8Array(INPUT_BYTES);
      for (const f of m.frames) {
        encodeInput(f, b);
        w.bytes(b);
      }
      break;
    }
    case 'ping':
      w.u8(T.Ping).u32(m.id).f64(m.time);
      break;
  }
  return w.finish();
}

export function decodeClient(data: Uint8Array): ClientMessage {
  if (data.length > MAX_MESSAGE_BYTES) throw new ProtocolError('message too large');
  const r = new ByteReader(data);
  let m: ClientMessage;
  switch (r.u8()) {
    case T.Hello:
      m = { type: 'hello', protocol: r.u16(), ticket: r.ascii(MAX_TICKET_LENGTH), name: r.ascii(MAX_NAME_LENGTH) };
      break;
    case T.Input: {
      const round = r.u16(), firstTick = r.u32();
      const n = r.u8();
      if (n < 1 || n > MAX_INPUT_BATCH) throw new ProtocolError('bad input batch size');
      const frames: InputFrame[] = [];
      for (let i = 0; i < n; i++) frames.push(decodeInput(r.bytes(INPUT_BYTES)));
      m = { type: 'input', round, firstTick, frames };
      break;
    }
    case T.Ping:
      m = { type: 'ping', id: r.u32(), time: r.f64() };
      break;
    default:
      throw new ProtocolError('unknown client message type');
  }
  r.end();
  return m;
}

export function encodeServer(m: ServerMessage): Uint8Array {
  const w = new ByteWriter(m.type === 'snapshot' ? 16 + m.state.length * 4 : 128);
  switch (m.type) {
    case 'welcome':
      w.u8(T.Welcome).u16(m.protocol).u8(m.playerId).u8(m.snapshotInterval);
      break;
    case 'roster':
      w.u8(T.Roster).u16(m.players.length);
      for (const p of m.players) w.u8(p.id).ascii(p.name, MAX_NAME_LENGTH);
      break;
    case 'roundStart':
      w.u8(T.RoundStart).u16(m.round).ascii(m.mapId, MAX_ID_LENGTH).ascii(m.modeId, MAX_ID_LENGTH).u32(m.endTick)
        .i32Array(m.config).u32(m.configHash);
      break;
    case 'scores':
      w.u8(T.Scores).u16(m.round).u16(m.rows.length);
      for (const row of m.rows) writeScore(w, row);
      break;
    case 'roundEnd':
      w.u8(T.RoundEnd).u16(m.round).i16(m.winnerId).u32(m.nextRoundMs).ascii(m.nextMapId, MAX_ID_LENGTH).u16(m.standings.length);
      for (const row of m.standings) {
        writeScore(w, row);
        w.ascii(row.name, MAX_NAME_LENGTH);
      }
      break;
    case 'snapshot':
      w.u8(T.Snapshot).u16(m.round).u32(m.tick).i32(m.inputAck).i16(Math.max(-32768, Math.min(32767, m.inputSlack))).varIntArray(m.state);
      break;
    case 'pong':
      w.u8(T.Pong).u32(m.id).f64(m.time).u32(m.serverTick);
      break;
    case 'reject':
      w.u8(T.Reject).ascii(m.reason.slice(0, MAX_REASON_LENGTH), MAX_REASON_LENGTH);
      break;
  }
  return w.finish();
}

export function decodeServer(data: Uint8Array): ServerMessage {
  if (data.length > MAX_MESSAGE_BYTES) throw new ProtocolError('message too large');
  const r = new ByteReader(data);
  let m: ServerMessage;
  switch (r.u8()) {
    case T.Welcome:
      m = { type: 'welcome', protocol: r.u16(), playerId: r.u8(), snapshotInterval: r.u8() };
      break;
    case T.Roster:
      m = { type: 'roster', players: readRows(r, () => ({ id: r.u8(), name: r.ascii(MAX_NAME_LENGTH) })) };
      break;
    case T.RoundStart:
      m = {
        type: 'roundStart', round: r.u16(), mapId: r.ascii(MAX_ID_LENGTH), modeId: r.ascii(MAX_ID_LENGTH), endTick: r.u32(),
        config: r.i32Array(MAX_INTS), configHash: r.u32(),
      };
      break;
    case T.Scores:
      m = { type: 'scores', round: r.u16(), rows: readRows(r, () => readScore(r)) };
      break;
    case T.RoundEnd:
      m = {
        type: 'roundEnd', round: r.u16(), winnerId: r.i16(), nextRoundMs: r.u32(), nextMapId: r.ascii(MAX_ID_LENGTH),
        standings: readRows(r, () => ({ ...readScore(r), name: r.ascii(MAX_NAME_LENGTH) })),
      };
      break;
    case T.Snapshot:
      m = { type: 'snapshot', round: r.u16(), tick: r.u32(), inputAck: r.i32(), inputSlack: r.i16(), state: r.varIntArray(MAX_INTS) };
      break;
    case T.Pong:
      m = { type: 'pong', id: r.u32(), time: r.f64(), serverTick: r.u32() };
      break;
    case T.Reject:
      m = { type: 'reject', reason: r.ascii(MAX_REASON_LENGTH) };
      break;
    default:
      throw new ProtocolError('unknown server message type');
  }
  r.end();
  return m;
}

function writeScore(w: ByteWriter, s: ScoreRow): void {
  w.u8(s.playerId).u16(s.kills).u16(s.deaths).u16(s.assists).u32(s.damage);
}

function readScore(r: ByteReader): ScoreRow {
  return { playerId: r.u8(), kills: r.u16(), deaths: r.u16(), assists: r.u16(), damage: r.u32() };
}

function readRows<T>(r: ByteReader, read: () => T): T[] {
  const n = r.u16();
  if (n > MAX_ROWS) throw new ProtocolError(`more than ${MAX_ROWS} rows`);
  return Array.from({ length: n }, read);
}
