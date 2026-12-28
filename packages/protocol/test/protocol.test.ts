import { describe, expect, it } from 'vitest';
import { AIM_STEPS, BUTTON_MASK, Simulation, makeConfig, writeConfig, hashConfig, px, rect } from '@wiz/sim';
import {
  ConditionedConnection, LoopbackNetwork, MAX_INPUT_BATCH, MAX_NAME_LENGTH, channelOf, PROTOCOL_VERSION, ProtocolError,
  decodeClient, decodeServer, encodeClient, encodeServer, type ClientMessage, type ServerMessage,
} from '../src/index.js';

function snapshotState(): Int32Array {
  const sim = new Simulation({ solids: [rect(0, px(100), px(400), px(20))], spawns: [{ x: px(10), y: px(10) }] });
  sim.addPlayer(0);
  sim.addPlayer(7);
  sim.step();
  return sim.snapshot();
}

describe('codec', () => {
  it('round-trips every client message', () => {
    const msgs: ClientMessage[] = [
      { type: 'hello', protocol: PROTOCOL_VERSION, ticket: 'test', name: 'moe' },
      { type: 'input', round: 3, firstTick: 123456, frames: [{ buttons: 1, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 }, { buttons: BUTTON_MASK, aim: AIM_STEPS - 1, viewDelay: 0, pointX: 0, pointY: 0 }] },
      { type: 'ping', id: 9, time: 12345.678 },
      { type: 'command', command: { kind: 'side', side: 4 } },
      { type: 'command', command: { kind: 'format', format: { sides: 2, sideSize: 3 } } },
      { type: 'command', command: { kind: 'addBot', side: 1 } },
      { type: 'command', command: { kind: 'removeBot', playerId: 255 } },
      { type: 'command', command: { kind: 'start' } },
      { type: 'command', command: { kind: 'pick', offer: 9, option: 7 } },
    ];
    for (const m of msgs) expect(decodeClient(encodeClient(m))).toEqual(m);
  });

  it('round-trips every server message', () => {
    const cfg = makeConfig();
    const msgs: ServerMessage[] = [
      { type: 'welcome', protocol: PROTOCOL_VERSION, playerId: 3, snapshotInterval: 1 },
      { type: 'match', modeId: 'shrines', mapId: 'level1', played: 5, roundPoints: [1, 1, 2, 2, 3], over: true, winner: -1, sides: [{ side: 1, points: 3 }] },
      { type: 'draft', msLeft: 30000, waiting: [0, 255], offer: { number: 65535, options: [6, 0, 2], picksLeft: 1 }, takeAny: true },
      {
        type: 'matchEnd', winner: 1, roundPoints: [1, 2], rounds: [{ winner: -1, sides: [{ side: 0, points: 3 }] }, { winner: 1, sides: [] }], sides: [{ side: 1, points: 2 }],
        standings: [{ playerId: 3, kills: 1, deaths: 2, assists: 3, damage: 70000, shrines: 2, name: 'moe', side: 1, upgrades: [4, 4] }],
      },
      { type: 'draft', msLeft: 0, waiting: [], offer: null, takeAny: false },
      { type: 'roster', players: [{ id: 0, name: 'moe', side: -1, bot: false, upgrades: [] }, { id: 255, name: 'x'.repeat(MAX_NAME_LENGTH), side: 4, bot: true, upgrades: [0, 3, 3, 255] }] },
      { type: 'room', modeId: 'shrines', mapId: 'level1', hostId: -1, format: { sides: 5, sideSize: 1 } },
      { type: 'roundStart', round: 65535, mapId: 'level1', modeId: 'ffa', endTick: 18000, pointsToWin: 200, config: writeConfig(cfg), configHash: hashConfig(cfg) },
      { type: 'scores', round: 3, rows: [{ playerId: 0, kills: 1, deaths: 2, assists: 3, damage: 123456, shrines: 1 }], sides: [{ side: 1, points: 70000 }, { side: 0, points: 0 }] },
      { type: 'roundEnd', round: 3, winner: { playerId: -1, side: 2 }, next: 'room', nextMs: 15000, nextMapId: 'level2', standings: [{ playerId: 255, kills: 1, deaths: 2, assists: 3, damage: 4, shrines: 0, name: 'moe' }], sides: [] },
      { type: 'snapshot', round: 3, tick: 999, inputAck: 1003, inputSlack: -4, state: snapshotState() },
      { type: 'pong', id: 1, time: 55.5, serverTick: 77 },
      { type: 'reject', reason: 'server full' },
    ];
    for (const m of msgs) expect(decodeServer(encodeServer(m))).toEqual(m);
  });

  it('keeps a 10-player snapshot small', () => {
    const sim = new Simulation({ solids: [rect(0, px(100), px(400), px(20))], spawns: [{ x: px(10), y: px(10) }] });
    for (let i = 0; i < 10; i++) sim.addPlayer(i);
    const bytes = encodeServer({ type: 'snapshot', round: 3, tick: 1, inputAck: 0, inputSlack: 0, state: sim.snapshot() });
    // Combat fields and lag-compensation history made states bigger; varints keep it in check.
    // Delta compression against acked snapshots is the next step if bandwidth matters.
    expect(bytes.length).toBeLessThan(1400);
  });

  it('rejects malformed messages with ProtocolError, never anything else', () => {
    const good = encodeClient({ type: 'input', round: 3, firstTick: 5, frames: [{ buttons: 3, aim: 1, viewDelay: 0, pointX: 0, pointY: 0 }] });
    const cases: Uint8Array[] = [
      new Uint8Array(0),
      new Uint8Array([250]),
      good.subarray(0, good.length - 1), // truncated
      new Uint8Array([...good, 0]), // trailing byte
      new Uint8Array([2, 0, 0, 0, 0, 0, 0, MAX_INPUT_BATCH + 1]), // oversized batch
      new Uint8Array([2, 0, 0, 0, 0, 0, 0, 0]), // empty batch
      new Uint8Array([1, 1, 0, 0, 3, 0x41, 0x0a, 0x41]), // control char in name
      new Uint8Array(20000),
    ];
    for (const c of cases) expect(() => decodeClient(c)).toThrow(ProtocolError);
    // Fuzz: random bytes must only ever produce ProtocolError or a valid message.
    let s = 1;
    const rnd = (): number => ((s = (s * 1103515245 + 12345) >>> 0) >>> 16) & 0xff;
    for (let i = 0; i < 2000; i++) {
      const b = new Uint8Array(1 + (rnd() % 40)).map(() => rnd());
      b[0] = [1, 2, 3, 4, 64, 65, 66, 67, 68, 69, 70, 71, 72][rnd() % 13]!;
      for (const decode of [decodeClient, decodeServer]) {
        try {
          decode(b);
        } catch (e) {
          expect(e).toBeInstanceOf(ProtocolError);
        }
      }
    }
  });

  it('round-trips extreme int32 values through varints', () => {
    const state = new Int32Array([0, 1, -1, 63, -64, 64, 2 ** 31 - 1, -(2 ** 31), 123456789, -987654321]);
    const back = decodeServer(encodeServer({ type: 'snapshot', round: 3, tick: 1, inputAck: -1, inputSlack: 0, state }));
    expect(back.type === 'snapshot' && [...back.state]).toEqual([...state]);
  });

  it('refuses to encode invalid strings', () => {
    expect(() => encodeClient({ type: 'hello', protocol: 1, ticket: '', name: 'x'.repeat(100) })).toThrow(ProtocolError);
    expect(() => encodeClient({ type: 'hello', protocol: 1, ticket: '', name: 'é' })).toThrow(ProtocolError);
  });
});

describe('LoopbackNetwork', () => {
  it('delays by latency and keeps reliable messages ordered', () => {
    const net = new LoopbackNetwork(3);
    const { client, server } = net.connect({ latencyMs: 50, jitterMs: 30, loss: 0.5 });
    const got: number[] = [];
    server.onMessage = (d) => got.push(d[0]!);
    for (let i = 0; i < 20; i++) client.send(new Uint8Array([i]), 'reliable');
    net.update(49);
    expect(got).toEqual([]);
    net.update(200);
    expect(got).toEqual([...Array(20).keys()]);
  });

  it('drops roughly the configured share of unreliable packets', () => {
    const net = new LoopbackNetwork(5);
    const { client, server } = net.connect({ latencyMs: 10, jitterMs: 0, loss: 0.2 });
    let n = 0;
    server.onMessage = () => n++;
    for (let i = 0; i < 5000; i++) client.send(new Uint8Array([1]), 'unreliable');
    net.update(100);
    expect(n / 5000).toBeGreaterThan(0.75);
    expect(n / 5000).toBeLessThan(0.85);
  });

  it('closes both ends', () => {
    const net = new LoopbackNetwork();
    const { client, server } = net.connect();
    let reason = '';
    server.onClose = (r) => (reason = r);
    client.close('bye');
    expect(client.open).toBe(false);
    net.update(1);
    expect(reason).toBe('bye');
    expect(server.open).toBe(false);
  });
});

describe('ConditionedConnection', () => {
  const hello = encodeClient({ type: 'hello', protocol: PROTOCOL_VERSION, ticket: 'test', name: 'a' });
  const ping = encodeClient({ type: 'ping', id: 1, time: 0 });
  const pong = encodeServer({ type: 'pong', id: 1, time: 0, serverTick: 0 });

  it('knows which messages are reliable from their bytes', () => {
    expect(channelOf(hello)).toBe('reliable');
    expect(channelOf(encodeServer({ type: 'reject', reason: 'x' }))).toBe('reliable');
    expect(channelOf(encodeServer({ type: 'scores', round: 1, rows: [], sides: [] }))).toBe('reliable');
    expect(channelOf(ping)).toBe('unreliable');
    expect(channelOf(pong)).toBe('unreliable');
  });

  it('delays by the configured latency each way and loses unreliable traffic', () => {
    const net = new LoopbackNetwork();
    const real = net.connect();
    const at: number[] = [];
    let t = 0;
    real.server.onMessage = (d) => {
      at.push(t);
      if (channelOf(d) === 'unreliable') real.server.send(pong, 'unreliable');
    };
    const c = new ConditionedConnection(real.client, { up: { latencyMs: 30, jitterMs: 0, loss: 0 } }, 0);
    let back = -1;
    c.onMessage = () => {
      if (back < 0) back = t;
    };
    c.send(ping, 'unreliable');
    for (t = 0; t <= 100; t++) {
      c.update(t);
      net.update(t);
    }
    expect(at).toEqual([30]);
    expect(back - 60).toBeLessThanOrEqual(1); // +1 ms: the stand-in real link delivers on its next update

    // Total loss: pings vanish, the handshake still gets through.
    c.setConditions({ latencyMs: 0, jitterMs: 0, loss: 1 });
    at.length = 0;
    for (let i = 0; i < 20; i++) c.send(ping, 'unreliable');
    c.send(hello, 'reliable');
    for (; t <= 200; t++) {
      c.update(t);
      net.update(t);
    }
    expect(at.length).toBe(1);
  });

  it('passes closes through in both directions', () => {
    const net = new LoopbackNetwork();
    const real = net.connect();
    const c = new ConditionedConnection(real.client, { up: { latencyMs: 10, jitterMs: 0, loss: 0 } }, 0);
    let reason = '';
    c.onClose = (r) => (reason = r);
    real.server.close('kicked');
    for (let t = 0; t <= 20; t++) {
      net.update(t);
      c.update(t);
    }
    expect(reason).toBe('kicked');
    expect(c.open).toBe(false);
  });
});
