import { describe, expect, it } from 'vitest';
import { Button, NEUTRAL_INPUT, readState, type InputFrame } from '@wiz/sim';
import { LoopbackNetwork, PROTOCOL_VERSION, TEST_LOBBY_ID, decodeServer, encodeClient, type ServerMessage } from '@wiz/protocol';
import { level1 } from '@wiz/maps';
import { GameServer, InputBuffer, fighterBot, freeForAll, DropInLobby, type DropInLobbySettings } from '../src/index.js';

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

function setup(settings: Partial<DropInLobbySettings> = {}) {
  const net = new LoopbackNetwork(1);
  const errors: unknown[] = [];
  const server = new GameServer({ onError: (e) => errors.push(e) });
  server.openLobby(() => new DropInLobby({ id: TEST_LOBBY_ID, name: 'Test', levels: [level1], mode: freeForAll(), ...settings }));
  const join = (name = 'p', { ticket = TEST_LOBBY_ID, protocol = PROTOCOL_VERSION } = {}) => {
    const link = net.connect();
    const got: ServerMessage[] = [];
    link.client.onMessage = (d) => got.push(decodeServer(d));
    server.connect(link.server);
    link.client.send(encodeClient({ type: 'hello', protocol, ticket, name }), 'reliable');
    net.update(0); // hello arrives
    net.update(0); // welcome arrives
    const all = <T extends ServerMessage['type']>(type: T) => got.filter((m): m is Of<T> => m.type === type);
    return { link, got, all, last: <T extends ServerMessage['type']>(type: T) => all(type).at(-1)! };
  };
  const run = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) server.tick();
    net.update(0);
  };
  return { net, server, errors, join, run, lobby: () => server.lobby(TEST_LOBBY_ID) as DropInLobby };
}

describe('InputBuffer', () => {
  it('takes one input per tick, repeats the last when missing, ignores late and duplicate frames', () => {
    const b = new InputBuffer(60);
    const r: InputFrame = { buttons: Button.Right, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 };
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

describe('bots filling a lobby', () => {
  it('makes up the numbers, one leaving for each player who joins and coming back when they go', () => {
    const { join, net, run, lobby, errors } = setup({ fill: { players: 3, bot: () => fighterBot(1) } });
    const inLobby = () => lobby().listing.players, inRound = () => lobby().round.sim.state.players.length;
    run(5);
    expect(inLobby()).toBe(0);
    const a = join('a');
    expect(a.last('roster').players.map((p) => p.name).sort()).toEqual(['Bot 1', 'Bot 2', 'a']);
    const b = join('b');
    expect(a.last('roster').players.map((p) => p.name).sort()).toEqual(['Bot 1', 'a', 'b']);
    const c = join('c');
    join('d');
    run(5);
    expect(a.last('roster').players.map((p) => p.name).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(inRound()).toBe(4);
    b.link.client.close();
    c.link.client.close();
    net.update(0);
    run(5);
    expect(a.last('roster').players.map((p) => p.name).sort()).toEqual(['Bot 1', 'a', 'd']);
    expect(inRound()).toBe(3);
    expect(errors).toEqual([]);
  });
});

describe('players who disappear', () => {
  const right: InputFrame = { ...NEUTRAL_INPUT, buttons: Button.Right };
  const input = (firstTick: number) => encodeClient({ type: 'input', round: 1, firstTick, frames: [right] });

  it('stops repeating the last input after half a second', () => {
    const b = new InputBuffer(60);
    b.add(0, [right], 0);
    for (let t = 0; t < 30; t++) expect(b.take(t)).toEqual(right);
    expect(b.take(30)).toEqual(NEUTRAL_INPUT);
    b.add(31, [right], 31);
    expect(b.take(31)).toEqual(right);
  });

  it('drops a connection that went silent without closing, and tells the others', () => {
    const { join, net, run, lobby } = setup();
    const gone = join('gone'), here = join('here');
    for (let s = 0; s < 11; s++) {
      here.link.client.send(encodeClient({ type: 'ping', id: s, time: 0 }), 'unreliable');
      net.update(0);
      run(60);
    }
    expect(here.last('roster').players.map((p) => p.name)).toEqual(['here']);
    expect(gone.link.client.open).toBe(false);
    expect(lobby().round.sim.state.players).toHaveLength(1);
  });

  it('drops someone who is connected but sends no inputs for a minute, not someone who plays', () => {
    const { join, net, run, lobby } = setup();
    const hidden = join('hidden'), here = join('here');
    for (let i = 0; i < 122; i++) {
      hidden.link.client.send(encodeClient({ type: 'ping', id: i, time: 0 }), 'unreliable');
      here.link.client.send(input(lobby().round.sim.tick), 'unreliable');
      net.update(0);
      run(30);
      if (i === 100) expect(hidden.link.client.open).toBe(true);
    }
    expect(hidden.link.client.open).toBe(false);
    expect(here.link.client.open).toBe(true);
  });
});

describe('joining', () => {
  it('sends a newcomer everything needed to play', () => {
    const { join } = setup();
    const a = join('a'), b = join('b');
    expect(a.got.slice(0, 5).map((m) => m.type)).toEqual(['welcome', 'roster', 'roundStart', 'scores', 'snapshot']);
    expect([a.last('welcome').playerId, b.last('welcome').playerId]).toEqual([0, 1]);
    expect(a.last('roundStart')).toMatchObject({ round: 1, mapId: 'level1', modeId: 'ffa', endTick: 5 * 60 * 60 });
    expect(a.last('roster').players).toEqual([{ id: 0, name: 'a', side: -1, bot: false, upgrades: [] }, { id: 1, name: 'b', side: -1, bot: false, upgrades: [] }]); // told about b too
  });

  it('tells players with the same or no name apart', () => {
    const { join } = setup();
    const long = 'x'.repeat(16);
    const c = ['moe', 'moe', '  ', long, long].map((n) => join(n)).at(-1)!;
    expect(c.last('roster').players.map((p) => p.name)).toEqual(['moe', 'moe 2', 'Player', long, `${'x'.repeat(14)} 2`]);
  });

  it('turns away wrong versions, unknown lobbies and players over the limit', () => {
    const { join, net, server, lobby } = setup({ maxPlayers: 1 });
    expect(join('old', { protocol: PROTOCOL_VERSION + 1 }).last('reject').reason).toMatch(/version/);
    expect(join('lost', { ticket: 'nope' }).last('reject').reason).toMatch(/no longer exists/);
    const one = join('1'), two = join('2');
    expect(two.got).toEqual([{ type: 'reject', reason: 'lobby full' }]);
    expect(two.link.client.open).toBe(false);
    one.link.client.close();
    net.update(0);
    expect(lobby().round.sim.state.players).toHaveLength(0);
    expect(server.listings()[0]).toMatchObject({ id: 'test', players: 0, maxPlayers: 1 });
  });

  it('does not give a leaver\'s id to the next player', () => {
    const { join, net } = setup();
    const a = join('a');
    a.link.client.close();
    net.update(0);
    expect(join('b').last('welcome').playerId).toBe(1);
  });

  it('hangs up on connections that never say hello', () => {
    const { net, server, run } = setup();
    const silent = net.connect();
    server.connect(silent.server);
    run(700);
    expect(silent.client.open).toBe(false);
  });
});

describe('playing', () => {
  it('applies each tick\'s input and reports slack; ignores inputs for another round', () => {
    const { net, run, join, lobby } = setup();
    const { link, last, all } = join();
    const frames = Array<InputFrame>(10).fill({ buttons: Button.Right, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 });
    link.client.send(encodeClient({ type: 'input', round: 2, firstTick: 0, frames }), 'unreliable');
    net.update(0);
    expect(lobby().clientStats()[0]!.received).toBe(0);
    link.client.send(encodeClient({ type: 'input', round: 1, firstTick: 0, frames }), 'unreliable');
    net.update(0);
    run(10);
    expect(all('snapshot')[1]!.inputSlack).toBe(9);
    expect(readState(last('snapshot').state).players[0]!.vx).toBeGreaterThan(0);
    expect(last('snapshot').tick).toBe(10);
  });

  it('survives garbage and floods, and disconnects abusive clients', () => {
    const { net, server, join, run } = setup();
    const { link } = join();
    for (let i = 0; i < 5; i++) link.client.send(new Uint8Array([2, 0, 0]), 'unreliable');
    net.update(0);
    expect(server.stats.protocolErrors).toBe(5);
    for (let i = 0; i < 1000; i++) link.client.send(encodeClient({ type: 'ping', id: i, time: 0 }), 'unreliable');
    net.update(0);
    expect(server.stats.droppedMessages).toBeGreaterThan(500);
    for (let i = 0; i < 300; i++) {
      run(1);
      link.client.send(new Uint8Array([99]), 'unreliable');
      net.update(0);
    }
    net.update(0);
    expect(link.client.open).toBe(false);
  });

  it('a lobby that fails is restarted without touching the others', () => {
    const { server, errors, join, run, lobby, net } = setup();
    const other = server.openLobby(() => new DropInLobby({ id: 'other', name: 'Other', levels: [level1], mode: freeForAll() }));
    const a = join('a'), b = join('b', { ticket: 'other' });
    const broken = lobby();
    broken.addBot(() => {
      throw new Error('boom');
    });
    run(5);
    net.update(0);
    expect(errors).toHaveLength(1);
    expect(a.link.client.open).toBe(false);
    expect(lobby()).not.toBe(broken);
    expect(b.link.client.open).toBe(true);
    expect(other.round.sim.tick).toBe(5);
  });
});

describe('rounds', () => {
  it('ends on time, shows the results, then starts afresh with everyone still there', () => {
    const { join, run, lobby } = setup({ mode: freeForAll(100), intermissionTicks: 60 });
    lobby().addBot(() => NEUTRAL_INPUT);
    const a = join('a');
    run(99);
    expect(a.all('roundEnd')).toHaveLength(0);
    run(1);
    expect(a.last('roundEnd')).toMatchObject({ round: 1, winner: { playerId: -1, side: -1 }, next: 'round', nextMs: 1000 });
    expect(a.last('roundEnd').standings.map((s) => s.name)).toEqual(['Bot 1', 'a']);
    const snapshots = a.all('snapshot').length;
    run(30);
    expect(a.all('snapshot')).toHaveLength(snapshots); // frozen
    const late = join('late'); // between rounds: gets the results and the time that is left
    expect(late.last('roundEnd')).toMatchObject({ round: 1, nextMs: 500 });
    expect(late.last('roundEnd').standings).toHaveLength(2);
    run(30);
    expect(a.last('roundStart').round).toBe(2);
    expect(a.last('snapshot')).toMatchObject({ round: 2, tick: 0 });
    expect(a.last('scores')).toMatchObject({ round: 2 });
    expect(lobby().round.sim.state.players.map((p) => p.id)).toEqual([0, 1, 2]);
  });

  it('goes through its levels in turn', () => {
    const second = { id: 'second', def: level1.def };
    const { join, run } = setup({ levels: [level1, second], mode: freeForAll(10), intermissionTicks: 5 });
    const a = join();
    run(40);
    expect(a.all('roundStart').map((m) => m.mapId)).toEqual(['level1', 'second', 'level1']);
    expect(a.all('roundEnd').slice(0, 2).map((m) => m.nextMapId)).toEqual(['second', 'level1']); // announced ahead
  });

  it('sends scores only when they change', () => {
    const { join, run } = setup();
    const a = join();
    run(15);
    const n = a.all('scores').length;
    run(300);
    expect(a.all('scores')).toHaveLength(n);
  });
});
