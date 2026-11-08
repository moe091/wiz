import { INPUT_BYTES, decodeInput, encodeInput, type InputFrame } from '@wiz/sim';
import { ByteReader, ByteWriter, ProtocolError } from './bytes.js';
import type { Channel } from './transport.js';

/**
 * Wire protocol. Designed for unreliable, unordered delivery from the start
 * (WebTransport datagrams later), even while running over WebSocket:
 * - inputs are sent redundantly in batches keyed by tick, so loss is absorbed;
 * - snapshots carry their tick and the receiver drops anything older;
 * - nothing depends on a message arriving exactly once, except the handshake,
 *   which uses the reliable channel.
 */
export const PROTOCOL_VERSION = 2;
export const MAX_MESSAGE_BYTES = 16 * 1024;
export const MAX_INPUT_BATCH = 16;
export const MAX_NAME_LENGTH = 24;
export const MAX_ID_LENGTH = 32;
export const MAX_REASON_LENGTH = 120;
/** Generous bound on snapshot/config payloads (ints). */
const MAX_INTS = 4096;

const T = {
  Hello: 1,
  Input: 2,
  Ping: 3,
  Welcome: 64,
  Snapshot: 65,
  Pong: 66,
  Reject: 67,
} as const;

/**
 * The channel a message is sent on, from its encoded bytes: the handshake
 * (hello, welcome, reject) is reliable, everything else unreliable. Lets
 * relays and network simulators treat messages right without decoding them.
 */
export function channelOf(data: Uint8Array): Channel {
  const t = data[0];
  return t === T.Hello || t === T.Welcome || t === T.Reject ? 'reliable' : 'unreliable';
}

export type ClientMessage =
  | { readonly type: 'hello'; readonly protocol: number; readonly name: string }
  | {
      readonly type: 'input';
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
      readonly mapId: string;
      /** Ticks between snapshots. */
      readonly snapshotInterval: number;
      /** writeConfig() output; verify against configHash. */
      readonly config: Int32Array;
      readonly configHash: number;
    }
  | {
      readonly type: 'snapshot';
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
      w.u8(T.Hello).u16(m.protocol).ascii(m.name, MAX_NAME_LENGTH);
      break;
    case 'input': {
      if (m.frames.length < 1 || m.frames.length > MAX_INPUT_BATCH) throw new ProtocolError('bad input batch size');
      w.u8(T.Input).u32(m.firstTick).u8(m.frames.length);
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
      m = { type: 'hello', protocol: r.u16(), name: r.ascii(MAX_NAME_LENGTH) };
      break;
    case T.Input: {
      const firstTick = r.u32();
      const n = r.u8();
      if (n < 1 || n > MAX_INPUT_BATCH) throw new ProtocolError('bad input batch size');
      const frames: InputFrame[] = [];
      for (let i = 0; i < n; i++) frames.push(decodeInput(r.bytes(INPUT_BYTES)));
      m = { type: 'input', firstTick, frames };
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
      w.u8(T.Welcome).u16(m.protocol).u8(m.playerId).ascii(m.mapId, MAX_ID_LENGTH).u8(m.snapshotInterval)
        .i32Array(m.config).u32(m.configHash);
      break;
    case 'snapshot':
      w.u8(T.Snapshot).u32(m.tick).i32(m.inputAck).i16(Math.max(-32768, Math.min(32767, m.inputSlack))).varIntArray(m.state);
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
      m = {
        type: 'welcome', protocol: r.u16(), playerId: r.u8(), mapId: r.ascii(MAX_ID_LENGTH),
        snapshotInterval: r.u8(), config: r.i32Array(MAX_INTS), configHash: r.u32(),
      };
      break;
    case T.Snapshot:
      m = { type: 'snapshot', tick: r.u32(), inputAck: r.i32(), inputSlack: r.i16(), state: r.varIntArray(MAX_INTS) };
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
