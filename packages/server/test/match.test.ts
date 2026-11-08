import { describe, expect, it } from 'vitest';
import { Button, NEUTRAL_INPUT, readState, type InputFrame } from '@wiz/sim';
import { LoopbackNetwork, PROTOCOL_VERSION, decodeServer, encodeClient, type ServerMessage } from '@wiz/protocol';
import { playground } from '@wiz/maps';
import { InputBuffer, Match, wanderBot } from '../src/index.js';

function setup() {
  const net = new LoopbackNetwork(1);
  const match = new Match({ mapId: playground.id, map: playground.def });
  const join = (name = 'p') => {
    const link = net.connect();
    const got: ServerMessage[] = [];
    link.client.onMessage = (d) => got.push(decodeServer(d));
    match.connect(link.server);
    link.client.send(encodeClient({ type: 'hello', protocol: PROTOCOL_VERSION, name }), 'reliable');
    net.update(0); // hello arrives
    net.update(0); // welcome arrives
    return { link, got };
  };
  return { net, match, join };
}

describe('InputBuffer', () => {
  it('takes one input per tick, repeats the last when missing, ignores late and duplicate frames', () => {
    const b = new InputBuffer(60);
    const r: InputFrame = { buttons: Button.Right, aim: 0, viewDelay: 0 };
    b.add(10, [r, r, r], 10);
    b.add(10, [r, r, r], 10); // redundant resend
    expect(b.received).toBe(3);
    expect(b.take(10)).toEqual(r);
    expect(b.take(13)).toEqual(r); // missing: repeat last
    expect(b.missed).toBe(1);
    b.add(5, [NEUTRAL_INPUT], 14);
    expect(b.late).toBe(0); // older than newest: a redundant copy, not a late input
    b.add(14, Array(200).fill(r) as InputFrame[], 14);
    expect(b.received).toBeLessThanOrEqual(3 + 61);
  });
});

describe('Match', () => {
  it('welcomes a client with config, id and a snapshot', () => {
    const { join } = setup();
    const a = join('a');
    const b = join('b');
    expect(a.got.map((m) => m.type)).toEqual(['welcome', 'snapshot']);
    const wa = a.got[0]!, wb = b.got[0]!;
    if (wa.type !== 'welcome' || wb.type !== 'welcome') throw new Error();
    expect([wa.playerId, wb.playerId]).toEqual([0, 1]);
    expect(wa.mapId).toBe('playground');
  });

  it('applies each tick\'s input and reports slack', () => {
    const { net, match, join } = setup();
    const { link, got } = join();
    const t = match.currentTick;
    const frames = Array<InputFrame>(10).fill({ buttons: Button.Right, aim: 0, viewDelay: 0 });
    link.client.send(encodeClient({ type: 'input', firstTick: t, frames }), 'unreliable');
    net.update(0);
    for (let i = 0; i < 10; i++) match.tick();
    net.update(0);
    const snaps = got.filter((m) => m.type === 'snapshot');
    const first = snaps[1]!, last = snaps.at(-1)!;
    if (first.type !== 'snapshot' || last.type !== 'snapshot') throw new Error();
    expect(first.inputSlack).toBe(9);
    expect(readState(last.state).players[0]!.vx).toBeGreaterThan(0);
    expect(last.tick).toBe(t + 10);
  });

  it('frees the slot on disconnect and rejects when full', () => {
    const net = new LoopbackNetwork();
    const match = new Match({ mapId: 'x', map: playground.def, maxPlayers: 1 });
    const one = net.connect(), two = net.connect();
    const msgs: ServerMessage[] = [];
    two.client.onMessage = (d) => msgs.push(decodeServer(d));
    match.connect(one.server);
    match.connect(two.server);
    one.client.send(encodeClient({ type: 'hello', protocol: PROTOCOL_VERSION, name: '1' }), 'reliable');
    net.update(0);
    two.client.send(encodeClient({ type: 'hello', protocol: PROTOCOL_VERSION, name: '2' }), 'reliable');
    net.update(0);
    net.update(0);
    expect(msgs[0]).toEqual({ type: 'reject', reason: 'match full' });
    expect(two.client.open).toBe(false);
    one.client.close();
    net.update(0);
    expect(match.sim.state.players).toHaveLength(0);
  });

  it('rejects a wrong protocol version', () => {
    const net = new LoopbackNetwork();
    const match = new Match({ mapId: 'x', map: playground.def });
    const l = net.connect();
    match.connect(l.server);
    l.client.send(encodeClient({ type: 'hello', protocol: PROTOCOL_VERSION + 1, name: 'old' }), 'reliable');
    net.update(0);
    net.update(0);
    expect(l.client.open).toBe(false);
  });

  it('survives garbage and floods, and disconnects abusive clients', () => {
    const { net, match, join } = setup();
    const { link } = join();
    for (let i = 0; i < 5; i++) link.client.send(new Uint8Array([2, 0, 0]), 'unreliable');
    net.update(0);
    expect(match.stats.protocolErrors).toBe(5);
    for (let i = 0; i < 1000; i++) link.client.send(encodeClient({ type: 'ping', id: i, time: 0 }), 'unreliable');
    net.update(0);
    expect(match.stats.droppedMessages).toBeGreaterThan(500);
    for (let i = 0; i < 300; i++) {
      match.tick();
      link.client.send(new Uint8Array([99]), 'unreliable');
      net.update(0);
    }
    net.update(0);
    expect(link.client.open).toBe(false);
  });

  it('runs bots', () => {
    const match = new Match({ mapId: 'x', map: playground.def });
    const id = match.addBot(wanderBot(1));
    for (let i = 0; i < 120; i++) match.tick();
    expect(match.sim.getPlayer(id)!.x).not.toBe(playground.def.spawns[0]!.x);
  });
});
