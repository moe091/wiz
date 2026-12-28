import { INPUT_BYTES, decodeInput, encodeInput, type InputFrame } from '@wiz/sim';
import { ByteReader, ByteWriter, ProtocolError } from './bytes.js';
import type { RoomCommand, RoomFormat } from './rooms.js';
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
export const PROTOCOL_VERSION = 17;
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
/** What follows a round, by its number on the wire. */
const NEXT = ['round', 'room', 'draft'] as const;
export type NextPhase = (typeof NEXT)[number];

const T = {
  Hello: 1,
  Input: 2,
  Ping: 3,
  Command: 4,
  Welcome: 64,
  Snapshot: 65,
  Pong: 66,
  Reject: 67,
  Roster: 68,
  RoundStart: 69,
  Scores: 70,
  RoundEnd: 71,
  Room: 72,
  Match: 73,
  Draft: 74,
  MatchEnd: 75,
} as const;

/** Room commands on the wire. */
const C = { Side: 1, Format: 2, AddBot: 3, RemoveBot: 4, Start: 5, Pick: 6, Take: 7 } as const;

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
  /** Times they were there when their side claimed a shrine. */
  readonly shrines: number;
}

export interface RosterEntry {
  readonly id: number;
  readonly name: string;
  /** The side they play for, or -1 when there are none. */
  readonly side: number;
  readonly bot: boolean;
  /** Upgrade ids they have picked in this match. */
  readonly upgrades: readonly number[];
}

/** A side's team points in a round, or its points in a match. */
export interface SideScore {
  readonly side: number;
  readonly points: number;
}

/** Who won: a player, or a side when the mode is played by sides. Both -1: nobody. */
export interface Winner {
  readonly playerId: number;
  readonly side: number;
}

/** A final score. Carries the name, so it still reads right after the player has left. */
export interface Standing extends ScoreRow {
  readonly name: string;
}

/** What a player can pick from now. */
export interface DraftOffer {
  /** To be sent back with the pick. */
  readonly number: number;
  /** Upgrade ids. */
  readonly options: readonly number[];
  /** Picks left before the next round, this one included. */
  readonly picksLeft: number;
}

/** How one round of a match went. */
export interface RoundRecord {
  /** The side that won it, or -1. */
  readonly winner: number;
  /** Team points, best first. */
  readonly sides: readonly SideScore[];
}

/** What someone did over a whole match. */
export interface MatchStanding extends Standing {
  readonly side: number;
  readonly upgrades: readonly number[];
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
  | { readonly type: 'command'; readonly command: RoomCommand }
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
  /** We are in the room, before or between matches. Sent on entering it and on changes; match or roundStart leaves it. */
  | {
      readonly type: 'room';
      readonly modeId: string;
      /** What will be played, so clients can load it in the meantime. */
      readonly mapId: string;
      readonly hostId: number;
      readonly format: RoomFormat;
    }
  /** We are in a match of several rounds, and this is its score. Sent when it starts and after every round. */
  | {
      readonly type: 'match';
      readonly modeId: string;
      /** What will be played next, so clients can load it in the meantime. */
      readonly mapId: string;
      /** Rounds finished so far. */
      readonly played: number;
      /** What winning each round is worth: one entry per round. */
      readonly roundPoints: readonly number[];
      readonly over: boolean;
      /** Once it is over: the side that won, or -1 for a draw. */
      readonly winner: number;
      /** Points in the match, best first. */
      readonly sides: readonly SideScore[];
    }
  /** Everything about a match that is over, to look at for as long as one likes. The room follows. */
  | {
      readonly type: 'matchEnd';
      /** The side that won, or -1 for a draw. */
      readonly winner: number;
      /** What winning each round was worth. With fewer in `rounds`, it was decided early. */
      readonly roundPoints: readonly number[];
      readonly rounds: readonly RoundRecord[];
      /** Points in the match, best first. */
      readonly sides: readonly SideScore[];
      /** Totals over all rounds, best first. */
      readonly standings: readonly MatchStanding[];
    }
  /** Upgrades are being picked before the next round. Sent to each player when that starts and whenever someone picks; roundStart ends it. */
  | {
      readonly type: 'draft';
      readonly msLeft: number;
      /** Players who still have to pick. */
      readonly waiting: readonly number[];
      /** Null once this player is done. */
      readonly offer: DraftOffer | null;
      /** This player may also take any upgrade, for testing (the 'take' command). */
      readonly takeAny: boolean;
    }
  /** A round to play (or, in an intermission, the one that just ended). A snapshot follows. */
  | {
      readonly type: 'roundStart';
      readonly round: number;
      readonly mapId: string;
      readonly modeId: string;
      /** The round is over when the sim reaches this tick. 0: no time limit. */
      readonly endTick: number;
      /** Or when a side has this many team points. 0: points don't end it. */
      readonly pointsToWin: number;
      /** writeConfig() output; verify against configHash. */
      readonly config: Int32Array;
      readonly configHash: number;
    }
  /** Current scores, best first. `sides` is empty when the mode isn't played by sides. */
  | { readonly type: 'scores'; readonly round: number; readonly rows: readonly ScoreRow[]; readonly sides: readonly SideScore[] }
  | {
      readonly type: 'roundEnd';
      readonly round: number;
      readonly winner: Winner;
      /** What follows: another round, back to the room, or upgrades to pick. */
      readonly next: NextPhase;
      /** Time until then, from when this was sent. */
      readonly nextMs: number;
      /** The next round's map, so clients can load it in the meantime. */
      readonly nextMapId: string;
      /** Final scores, best first. */
      readonly standings: readonly Standing[];
      readonly sides: readonly SideScore[];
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
    case 'command':
      w.u8(T.Command);
      writeCommand(w, m.command);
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
    case T.Command:
      m = { type: 'command', command: readCommand(r) };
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
      for (const p of m.players) {
        w.u8(p.id).ascii(p.name, MAX_NAME_LENGTH).i16(p.side).u8(p.bot ? 1 : 0);
        writeBytes(w, p.upgrades);
      }
      break;
    case 'room':
      w.u8(T.Room).ascii(m.modeId, MAX_ID_LENGTH).ascii(m.mapId, MAX_ID_LENGTH).i16(m.hostId).u8(m.format.sides).u8(m.format.sideSize);
      break;
    case 'match':
      w.u8(T.Match).ascii(m.modeId, MAX_ID_LENGTH).ascii(m.mapId, MAX_ID_LENGTH).u8(m.played).u8(m.over ? 1 : 0).i16(m.winner);
      writeBytes(w, m.roundPoints);
      writeSides(w, m.sides);
      break;
    case 'matchEnd':
      w.u8(T.MatchEnd).i16(m.winner);
      writeBytes(w, m.roundPoints);
      w.u16(m.rounds.length);
      for (const round of m.rounds) {
        w.i16(round.winner);
        writeSides(w, round.sides);
      }
      writeSides(w, m.sides);
      w.u16(m.standings.length);
      for (const s of m.standings) {
        writeScore(w, s);
        w.ascii(s.name, MAX_NAME_LENGTH).i16(s.side);
        writeBytes(w, s.upgrades);
      }
      break;
    case 'draft':
      w.u8(T.Draft).u32(m.msLeft).u8(m.takeAny ? 1 : 0);
      writeBytes(w, m.waiting);
      w.u8(m.offer ? 1 : 0);
      if (m.offer) {
        w.u16(m.offer.number).u8(m.offer.picksLeft);
        writeBytes(w, m.offer.options);
      }
      break;
    case 'roundStart':
      w.u8(T.RoundStart).u16(m.round).ascii(m.mapId, MAX_ID_LENGTH).ascii(m.modeId, MAX_ID_LENGTH).u32(m.endTick).u16(m.pointsToWin)
        .i32Array(m.config).u32(m.configHash);
      break;
    case 'scores':
      w.u8(T.Scores).u16(m.round).u16(m.rows.length);
      for (const row of m.rows) writeScore(w, row);
      writeSides(w, m.sides);
      break;
    case 'roundEnd':
      w.u8(T.RoundEnd).u16(m.round)
        .i16(m.winner.playerId).i16(m.winner.side).u8(NEXT.indexOf(m.next)).u32(m.nextMs).ascii(m.nextMapId, MAX_ID_LENGTH).u16(m.standings.length);
      for (const row of m.standings) {
        writeScore(w, row);
        w.ascii(row.name, MAX_NAME_LENGTH);
      }
      writeSides(w, m.sides);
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
      m = { type: 'roster', players: readRows(r, () => ({ id: r.u8(), name: r.ascii(MAX_NAME_LENGTH), side: r.i16(), bot: r.u8() !== 0, upgrades: readBytes(r) })) };
      break;
    case T.Room:
      m = {
        type: 'room', modeId: r.ascii(MAX_ID_LENGTH), mapId: r.ascii(MAX_ID_LENGTH), hostId: r.i16(), format: { sides: r.u8(), sideSize: r.u8() },
      };
      break;
    case T.Match:
      m = {
        type: 'match', modeId: r.ascii(MAX_ID_LENGTH), mapId: r.ascii(MAX_ID_LENGTH), played: r.u8(), over: r.u8() !== 0, winner: r.i16(),
        roundPoints: readBytes(r), sides: readSides(r),
      };
      break;
    case T.MatchEnd:
      m = {
        type: 'matchEnd', winner: r.i16(), roundPoints: readBytes(r), rounds: readRows(r, () => ({ winner: r.i16(), sides: readSides(r) })), sides: readSides(r),
        standings: readRows(r, () => ({ ...readScore(r), name: r.ascii(MAX_NAME_LENGTH), side: r.i16(), upgrades: readBytes(r) })),
      };
      break;
    case T.Draft:
      m = { type: 'draft', msLeft: r.u32(), takeAny: r.u8() !== 0, waiting: readBytes(r), offer: r.u8() ? { number: r.u16(), picksLeft: r.u8(), options: readBytes(r) } : null };
      break;
    case T.RoundStart:
      m = {
        type: 'roundStart', round: r.u16(), mapId: r.ascii(MAX_ID_LENGTH), modeId: r.ascii(MAX_ID_LENGTH), endTick: r.u32(), pointsToWin: r.u16(),
        config: r.i32Array(MAX_INTS), configHash: r.u32(),
      };
      break;
    case T.Scores:
      m = { type: 'scores', round: r.u16(), rows: readRows(r, () => readScore(r)), sides: readSides(r) };
      break;
    case T.RoundEnd:
      m = {
        type: 'roundEnd', round: r.u16(), winner: { playerId: r.i16(), side: r.i16() }, next: readNext(r), nextMs: r.u32(), nextMapId: r.ascii(MAX_ID_LENGTH),
        standings: readRows(r, () => ({ ...readScore(r), name: r.ascii(MAX_NAME_LENGTH) })), sides: readSides(r),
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

function writeCommand(w: ByteWriter, c: RoomCommand): void {
  switch (c.kind) {
    case 'side':
      w.u8(C.Side).u8(c.side);
      break;
    case 'format':
      w.u8(C.Format).u8(c.format.sides).u8(c.format.sideSize);
      break;
    case 'addBot':
      w.u8(C.AddBot).u8(c.side);
      break;
    case 'removeBot':
      w.u8(C.RemoveBot).u8(c.playerId);
      break;
    case 'start':
      w.u8(C.Start);
      break;
    case 'pick':
      w.u8(C.Pick).u16(c.offer).u8(c.option);
      break;
    case 'take':
      w.u8(C.Take).u8(c.upgrade);
      break;
  }
}

/** Well-formed, but whether it makes sense is for the room to judge. */
function readCommand(r: ByteReader): RoomCommand {
  switch (r.u8()) {
    case C.Side:
      return { kind: 'side', side: r.u8() };
    case C.Format:
      return { kind: 'format', format: { sides: r.u8(), sideSize: r.u8() } };
    case C.AddBot:
      return { kind: 'addBot', side: r.u8() };
    case C.RemoveBot:
      return { kind: 'removeBot', playerId: r.u8() };
    case C.Start:
      return { kind: 'start' };
    case C.Pick:
      return { kind: 'pick', offer: r.u16(), option: r.u8() };
    case C.Take:
      return { kind: 'take', upgrade: r.u8() };
    default:
      throw new ProtocolError('unknown room command');
  }
}

function readNext(r: ByteReader): NextPhase {
  const next = NEXT[r.u8()];
  if (!next) throw new ProtocolError('unknown phase');
  return next;
}

/** A short list of small numbers, such as player or upgrade ids. */
function writeBytes(w: ByteWriter, list: readonly number[]): void {
  w.u16(list.length);
  for (const v of list) w.u8(v);
}

const readBytes = (r: ByteReader): number[] => readRows(r, () => r.u8());

function writeSides(w: ByteWriter, sides: readonly SideScore[]): void {
  w.u16(sides.length);
  for (const s of sides) w.u8(s.side).u32(s.points);
}

const readSides = (r: ByteReader): SideScore[] => readRows(r, () => ({ side: r.u8(), points: r.u32() }));

function writeScore(w: ByteWriter, s: ScoreRow): void {
  w.u8(s.playerId).u16(s.kills).u16(s.deaths).u16(s.assists).u32(s.damage).u16(s.shrines);
}

function readScore(r: ByteReader): ScoreRow {
  return { playerId: r.u8(), kills: r.u16(), deaths: r.u16(), assists: r.u16(), damage: r.u32(), shrines: r.u16() };
}

function readRows<T>(r: ByteReader, read: () => T): T[] {
  const n = r.u16();
  if (n > MAX_ROWS) throw new ProtocolError(`more than ${MAX_ROWS} rows`);
  return Array.from({ length: n }, read);
}
