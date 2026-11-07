import { describe, expect, it } from 'vitest';
import { AIM_STEPS, BUTTON_MASK, Simulation, makeConfig, writeConfig, hashConfig, px, rect } from '@wiz/sim';
import {
  LoopbackNetwork, MAX_INPUT_BATCH, PROTOCOL_VERSION, ProtocolError,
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
      { type: 'hello', protocol: PROTOCOL_VERSION, name: 'moe' },
      { type: 'input', firstTick: 123456, frames: [{ buttons: 1, aim: 0 }, { buttons: BUTTON_MASK, aim: AIM_STEPS - 1 }] },
      { type: 'ping', id: 9, time: 12345.678 },
    ];
    for (const m of msgs) expect(decodeClient(encodeClient(m))).toEqual(m);
  });

  it('round-trips every server message', () => {
    const cfg = makeConfig();
    const msgs: ServerMessage[] = [
      { type: 'welcome', protocol: PROTOCOL_VERSION, playerId: 3, mapId: 'playground', snapshotInterval: 1, config: writeConfig(cfg), configHash: hashConfig(cfg) },
      { type: 'snapshot', tick: 999, inputAck: 1003, inputSlack: -4, state: snapshotState() },
      { type: 'pong', id: 1, time: 55.5, serverTick: 77 },
      { type: 'reject', reason: 'server full' },
    ];
    for (const m of msgs) expect(decodeServer(encodeServer(m))).toEqual(m);
  });

  it('keeps a 10-player snapshot small', () => {
    const sim = new Simulation({ solids: [rect(0, px(100), px(400), px(20))], spawns: [{ x: px(10), y: px(10) }] });
    for (let i = 0; i < 10; i++) sim.addPlayer(i);
    const bytes = encodeServer({ type: 'snapshot', tick: 1, inputAck: 0, inputSlack: 0, state: sim.snapshot() });
    expect(bytes.length).toBeLessThan(900);
  });

  it('rejects malformed messages with ProtocolError, never anything else', () => {
    const good = encodeClient({ type: 'input', firstTick: 5, frames: [{ buttons: 3, aim: 1 }] });
    const cases: Uint8Array[] = [
      new Uint8Array(0),
      new Uint8Array([250]),
      good.subarray(0, good.length - 1), // truncated
      new Uint8Array([...good, 0]), // trailing byte
      new Uint8Array([2, 0, 0, 0, 0, MAX_INPUT_BATCH + 1]), // oversized batch
      new Uint8Array([2, 0, 0, 0, 0, 0]), // empty batch
      new Uint8Array([1, 1, 0, 3, 0x41, 0x0a, 0x41]), // control char in name
      new Uint8Array(20000),
    ];
    for (const c of cases) expect(() => decodeClient(c)).toThrow(ProtocolError);
    // Fuzz: random bytes must only ever produce ProtocolError or a valid message.
    let s = 1;
    const rnd = (): number => ((s = (s * 1103515245 + 12345) >>> 0) >>> 16) & 0xff;
    for (let i = 0; i < 2000; i++) {
      const b = new Uint8Array(1 + (rnd() % 40)).map(() => rnd());
      b[0] = [1, 2, 3, 64, 65, 66, 67][rnd() % 7]!;
      for (const decode of [decodeClient, decodeServer]) {
        try {
          decode(b);
        } catch (e) {
          expect(e).toBeInstanceOf(ProtocolError);
        }
      }
    }
  });

  it('refuses to encode invalid strings', () => {
    expect(() => encodeClient({ type: 'hello', protocol: 1, name: 'x'.repeat(100) })).toThrow(ProtocolError);
    expect(() => encodeClient({ type: 'hello', protocol: 1, name: 'é' })).toThrow(ProtocolError);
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
