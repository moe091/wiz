import { describe, expect, it } from 'vitest';
import { NEUTRAL_INPUT, TICK_RATE, UpgradeId, addToBuild, type Build } from '@wiz/sim';
import { LoopbackNetwork, PROTOCOL_VERSION, ROOM_FORMATS, decodeServer, encodeClient, type RoomCommand, type ServerMessage } from '@wiz/protocol';
import { level1 } from '@wiz/maps';
import { GameServer, MATCH_RULES, MatchLobby, Room, shrineBattle, type MatchRules } from '../src/index.js';

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

describe('Room', () => {
  const room = (...seats: [id: number, side: number, bot?: boolean][]): Room => {
    const r = new Room();
    for (const [id, side, bot = false] of seats) r.sit(id, side, bot);
    return r;
  };

  it('sends newcomers to the emptiest side, and makes whoever is here longest the host', () => {
    const r = room([5, 0], [3, 1]);
    expect([r.hostId, r.freeSide()]).toEqual([5, 0]);
    r.sit(4, 0, false);
    expect(r.freeSide()).toBe(1);
    r.leave(5);
    expect(r.hostId).toBe(3);
    r.handOver(3, true); // a bot takes over
    expect(r.hostId).toBe(4);
    r.handOver(3, false); // and someone from it: they are the newest
    expect(r.hostId).toBe(4);
    r.leave(4);
    r.leave(3);
    expect(r.hostId).toBe(-1);
  });

  it('has bots make room for people, but not people', () => {
    const r = room([0, 0], [1, 1], [2, 1, true]);
    expect(r.move(0, 1)).toEqual([2]);
    expect(r.sideOf(0)).toBe(1);
    r.sit(3, 0, false);
    expect(r.move(3, 1)).toBeNull();
    expect(r.move(3, 7)).toBeNull();
    expect(r.move(3, 0)).toBeNull(); // already there
  });

  it('can start with uneven sides, but not with everybody on one', () => {
    expect(room([0, 0], [1, 0]).canStart).toBe(false);
    expect(room([0, 0], [1, 0], [2, 1, true]).canStart).toBe(true);
  });

  it('keeps people when the format changes, and drops the bots that no longer fit', () => {
    const r = room([0, 0], [1, 0], [2, 1, true], [3, 1, true]);
    expect(r.setFormat({ sides: 3, sideSize: 1 })).toEqual([3]);
    expect([0, 1, 2].map((id) => r.sideOf(id))).toEqual([0, 1, 2]);
    expect(r.hostId).toBe(0);
    expect(r.setFormat({ sides: 2, sideSize: 1 })).toEqual([2]);
    r.setFormat({ sides: 2, sideSize: 3 });
    r.sit(9, 0, false);
    expect(r.setFormat({ sides: 2, sideSize: 1 })).toBeNull(); // three people
    expect(r.setFormat({ sides: 200, sideSize: 200 })).toBeNull();
    expect(r.format).toEqual({ sides: 2, sideSize: 3 });
  });

  it('never overfills a side, whatever the formats and moves', () => {
    const r = new Room();
    let seed = 1;
    const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 5000; i++) {
      const id = rnd(12);
      if (r.sideOf(id) < 0) {
        if (r.freeSide() >= 0) r.sit(id, r.freeSide(), rnd(2) === 0);
      } else [() => r.leave(id), () => r.move(id, rnd(6)), () => r.handOver(id, rnd(2) === 0), () => r.setFormat(ROOM_FORMATS[rnd(ROOM_FORMATS.length)]!)][rnd(4)]!();
      const sides = Array.from({ length: 12 }, (_, p) => r.sideOf(p)).filter((s) => s >= 0);
      for (let s = 0; s < 6; s++) expect(sides.filter((x) => x === s).length).toBeLessThanOrEqual(s < r.format.sides ? r.format.sideSize : 0);
    }
  });
});

/** By default a match of one round, after a draft of 10 ticks. */
function setup({ roundTicks = 600, maxLobbies = 5, devgod = false, rules = {} as Partial<MatchRules> } = {}) {
  const net = new LoopbackNetwork(1);
  const errors: unknown[] = [];
  const server = new GameServer({
    onError: (e) => errors.push(e), maxLobbies,
    openByTicket: (t) => t.startsWith('open:') ? {
      id: t.slice(5), create: () => new MatchLobby({ id: t.slice(5), name: 'M', mode: shrineBattle({ roundTicks }), level: level1, newBot: () => () => NEUTRAL_INPUT, intermissionTicks: 60, devgod, rules: { roundPoints: [1], draftTicks: 10, ...rules } }),
    } : null,
  });
  const join = (name: string, ticket = 'm') => {
    const link = net.connect();
    const got: ServerMessage[] = [];
    link.client.onMessage = (d) => got.push(decodeServer(d));
    server.connect(link.server);
    link.client.send(encodeClient({ type: 'hello', protocol: PROTOCOL_VERSION, ticket, name }), 'reliable');
    net.update(0);
    net.update(0);
    const all = <T extends ServerMessage['type']>(type: T) => got.filter((m): m is Of<T> => m.type === type);
    return {
      got, all, last: <T extends ServerMessage['type']>(type: T) => all(type).at(-1)!,
      ask: (command: RoomCommand): void => {
        link.client.send(encodeClient({ type: 'command', command }), 'reliable');
        net.update(0);
        net.update(0);
      },
      leave: (): void => {
        link.client.close();
        net.update(0);
        net.update(0);
      },
      /** Everybody here as "name@side". */
      seats: (): string[] => all('roster').at(-1)!.players.map((p) => `${p.name}@${p.side}`),
    };
  };
  const run = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) server.tick();
    net.update(0);
  };
  return { server, errors, join, run, lobby: () => server.lobby('m')! };
}

describe('a match among friends', () => {
  it('opens with the creator\'s ticket, others join by its id', () => {
    const { join, server } = setup({ maxLobbies: 1 });
    expect(join('early').last('reject').reason).toMatch(/no longer exists/);
    const a = join('a', 'open:m'), b = join('b');
    expect(a.got.map((m) => m.type).slice(0, 3)).toEqual(['welcome', 'roster', 'room']);
    expect(b.last('room')).toMatchObject({ hostId: 0, modeId: 'shrines', mapId: 'level1', format: { sides: 2, sideSize: 2 } });
    expect(b.seats()).toEqual(['a@0', 'b@1']);
    expect(join('c', 'open:m').seats()).toHaveLength(3); // open already: just joins
    expect(join('d', 'open:n').last('reject').reason).toMatch(/full/);
    expect(server.listings()).toMatchObject([{ id: 'm', private: true, players: 3 }]);
  });

  it('lets everybody pick a side, and only the host do the rest', () => {
    const { join } = setup();
    const a = join('a', 'open:m'), b = join('b');
    b.ask({ kind: 'side', side: 0 });
    expect(a.seats()).toEqual(['a@0', 'b@0']);
    for (const command of [{ kind: 'addBot', side: 1 }, { kind: 'format', format: { sides: 3, sideSize: 1 } }, { kind: 'start' }] as const) b.ask(command);
    a.ask({ kind: 'start' }); // nobody on the other side
    expect(a.seats()).toEqual(['a@0', 'b@0']);
    expect(a.all('roundStart')).toHaveLength(0);
    a.ask({ kind: 'addBot', side: 1 });
    a.ask({ kind: 'addBot', side: 0 }); // full
    a.ask({ kind: 'removeBot', playerId: 1 }); // not a bot
    expect(b.seats()).toEqual(['a@0', 'b@0', 'Bot 1@1']);
    a.leave();
    expect(b.last('room').hostId).toBe(1);
    b.ask({ kind: 'removeBot', playerId: 2 });
    expect(b.seats()).toEqual(['b@0']);
  });

  it('plays with sides, scores for them, and returns to the room with everybody still there', () => {
    const { join, run, lobby } = setup({ roundTicks: 100 });
    const a = join('a', 'open:m'), b = join('b');
    a.ask({ kind: 'addBot', side: 0 });
    a.ask({ kind: 'start' });
    run(10);
    expect(b.last('roundStart')).toMatchObject({ round: 1, modeId: 'shrines' });
    expect(lobby().round!.sim.state.players.map((p) => p.side)).toEqual([0, 1, 0]);
    a.ask({ kind: 'side', side: 1 }); // too late
    // 45 damage and a kill for side 1.
    lobby().round!.scoreboard.apply([
      { type: 'hit', player: 0, other: 1, value: 45, tick: 1, x: 0, y: 0 }, { type: 'death', player: 0, other: 1, value: 0, tick: 1, x: 0, y: 0 },
    ]);
    run(100);
    expect(b.last('match')).toMatchObject({ played: 1, over: true, winner: 1, sides: [{ side: 1, points: 1 }, { side: 0, points: 0 }] });
    expect(b.last('roundEnd')).toMatchObject({ winner: { playerId: -1, side: 1 }, next: 'room', nextMs: 1000, sides: [{ side: 1, points: 7 }, { side: 0, points: 0 }] });
    const rooms = a.all('room').length;
    run(60);
    expect(a.all('room')).toHaveLength(rooms + 1);
    expect(a.seats()).toEqual(['a@0', 'b@1', 'Bot 1@0']);
    expect(a.last('roster').players.every((p) => p.upgrades.length === 0)).toBe(true);
    a.ask({ kind: 'start' });
    run(10);
    expect(b.last('roundStart')).toMatchObject({ round: 2, pointsToWin: 200 });
    run(200);
    a.ask({ kind: 'removeBot', playerId: 2 });
    a.ask({ kind: 'start' });
    run(10);
    expect(b.last('roundStart')).toMatchObject({ round: 3, pointsToWin: 80 }); // one against one
  });

  it('gives the place of someone who leaves to a bot, and back to whoever joins', () => {
    const { join, run, lobby, errors } = setup();
    const a = join('a', 'open:m'), b = join('b');
    a.ask({ kind: 'format', format: { sides: 2, sideSize: 1 } });
    a.ask({ kind: 'start' });
    run(20);
    const p = lobby().round!.sim.getPlayer(1)!;
    b.leave();
    run(10);
    expect(a.seats()).toEqual(['a@0', 'Bot 1@1']);
    const c = join('c');
    run(10);
    expect(c.last('welcome').playerId).toBe(1);
    expect(a.seats()).toEqual(['a@0', 'c@1']);
    expect(lobby().round!.sim.getPlayer(1)).toBe(p); // the same body, still in play
    expect(c.last('snapshot').tick).toBe(30);
    expect(join('d').last('reject').reason).toBe('lobby full');
    expect(errors).toEqual([]);
  });

  it('waits a minute for someone to come back before it closes', () => {
    const { join, run, server } = setup();
    join('a', 'open:m').leave();
    run(50 * TICK_RATE);
    const back = join('a');
    expect(back.last('room').hostId).toBe(back.last('welcome').playerId);
    run(1);
    back.leave();
    run(50 * TICK_RATE);
    expect(server.lobby('m')).toBeDefined();
    run(11 * TICK_RATE);
    expect(server.lobby('m')).toBeUndefined();
  });

  it('plays five rounds with a draft before each, and builds that grow', () => {
    const { join, run, lobby } = setup({ roundTicks: 50, rules: { ...MATCH_RULES, draftTicks: 300 } });
    const a = join('a', 'open:m'), b = join('b');
    a.ask({ kind: 'start' });
    expect(a.all('roundStart')).toHaveLength(0);
    const builds: Build[] = [[], []];
    for (let round = 1; round <= 4; round++) {
      expect(a.last('match')).toMatchObject({ played: round - 1, over: false, roundPoints: [1, 1, 2, 2, 3] });
      for (const [who, id] of [[a, 0], [b, 1]] as const) {
        expect(who.last('draft').offer).toMatchObject({ picksLeft: 2 });
        for (let i = 0; i < 2; i++) {
          const { number, options } = who.last('draft').offer!;
          expect(new Set(options).size).toBe(3);
          who.ask({ kind: 'pick', offer: number, option: 1 });
          who.ask({ kind: 'pick', offer: number, option: 1 }); // a double click takes only one
          builds[id] = addToBuild(builds[id]!, options[1]!);
          expect(who.last('roster').players[id]!.upgrades).toEqual(builds[id]);
        }
        expect(who.last('draft').offer).toBeNull();
      }
      expect(a.last('draft').msLeft).toBe(2000); // nobody left to wait for
      run(120);
      expect(a.all('roundStart')).toHaveLength(round);
      expect(lobby().round!.sim.state.players.map((p) => p.upgrades)).toEqual(builds);
      lobby().round!.scoreboard.apply([{ type: 'death', player: 1, other: 0, value: 0, tick: 1, x: 0, y: 0 }]);
      run(50);
      const over = round === 4; // 1 + 1 + 2 + 2 points, with 3 left
      expect(a.last('roundEnd')).toMatchObject({ winner: { side: 0 }, next: over ? 'room' : 'draft' });
      expect(a.last('match')).toMatchObject({ over, winner: over ? 0 : -1 });
      run(60);
    }
    // The whole match to look back at, and then the room.
    expect(a.got.slice(-3).map((m) => m.type)).toEqual(['matchEnd', 'roster', 'room']);
    const end = a.last('matchEnd');
    expect(end).toMatchObject({ winner: 0, roundPoints: [1, 1, 2, 2, 3], sides: [{ side: 0, points: 6 }, { side: 1, points: 0 }] });
    expect(end.rounds.map((r) => r.winner)).toEqual([0, 0, 0, 0]);
    expect(end.rounds[0]!.sides[0]).toEqual({ side: 0, points: 5 });
    expect(end.standings).toMatchObject([{ name: 'a', side: 0, kills: 4, deaths: 0 }, { name: 'b', side: 1, kills: 0, deaths: 4 }]);
    expect(end.standings.map((s) => s.upgrades)).toEqual(builds);
  });

  it('picks for those who don\'t, and for bots at once', () => {
    const { join, run, lobby } = setup({ rules: { draftTicks: 100 } });
    const a = join('a', 'open:m');
    a.ask({ kind: 'addBot', side: 1 });
    a.ask({ kind: 'start' });
    expect(a.last('draft')).toMatchObject({ msLeft: 1667, waiting: [0] });
    const has = (list: readonly { readonly upgrades: Build }[]) => list.map((p) => p.upgrades.length > 0);
    expect(has(a.last('roster').players)).toEqual([false, true]);
    run(100);
    expect(has(lobby().round!.sim.state.players)).toEqual([true, true]);
    expect(a.last('roster').players.map((p) => p.upgrades)).toEqual(lobby().round!.sim.state.players.map((p) => p.upgrades));
  });

  it('keeps going when people come and go during a draft', () => {
    const { join, run, lobby, errors } = setup({ rules: { draftTicks: 100, roundPoints: [1, 1] }, roundTicks: 20 });
    const a = join('a', 'open:m'), b = join('b');
    a.ask({ kind: 'start' });
    b.leave();
    expect(a.last('draft').waiting).toEqual([0]);
    expect(a.last('roster').players[1]).toMatchObject({ bot: true });
    const c = join('c'); // a free place on side 0 or 1, and time to pick
    expect(c.last('match').played).toBe(0);
    expect(c.last('draft').offer!.picksLeft).toBe(2);
    run(100 + 20 + 60);
    const d = join('d'); // in the second draft: has what the others got in the first
    const mine = d.last('roster').players.find((p) => p.name === 'd')!;
    expect(mine.upgrades.length).toBeGreaterThan(0);
    expect(d.last('draft').offer).toMatchObject({ picksLeft: 2 });
    run(100);
    expect(lobby().round!.sim.state.players.map((p) => p.upgrades.length > 0)).toEqual([true, true, true, true]);
    expect(errors).toEqual([]);
  });

  it('offers more to those who played well', () => {
    const { join, run, lobby } = setup({ rules: { draftTicks: 5, roundPoints: [1, 1] }, roundTicks: 20 });
    const a = join('a', 'open:m'), b = join('b');
    a.ask({ kind: 'start' });
    run(5);
    lobby().round!.scoreboard.apply([{ type: 'hit', player: 1, other: 0, value: 600, tick: 1, x: 0, y: 0 }]); // 30 points
    run(20 + 60);
    expect([a, b].map((x) => x.last('draft').offer!.options.length)).toEqual([5, 3]);
  });

  it('ignores picks that make no sense', () => {
    const { join, run, errors } = setup({ rules: { draftTicks: 100 } });
    const a = join('a', 'open:m');
    a.ask({ kind: 'pick', offer: 0, option: 0 }); // in the room
    a.ask({ kind: 'addBot', side: 1 });
    a.ask({ kind: 'start' });
    const now = a.last('draft').offer!.number;
    for (const [offer, option] of [[now, 3], [now, 255], [now + 1, 0], [now - 1, 0]] as const) a.ask({ kind: 'pick', offer, option });
    expect(a.last('roster').players[0]!.upgrades).toEqual([]);
    run(100);
    const before = a.last('roster').players[0]!.upgrades;
    a.ask({ kind: 'pick', offer: now + 1, option: 0 }); // the round has started
    expect(a.last('roster').players[0]!.upgrades).toEqual(before);
    expect(errors).toEqual([]);
  });

  it('lets only developers take any upgrade, during drafts, and only when told to', () => {
    const { join, run, errors } = setup({ devgod: true, rules: { draftTicks: 100 } });
    const a = join('moe_dev', 'open:m'), b = join('b'), c = join('moe_dev'); // the second becomes "moe_dev 2"
    const upgradesOf = (id: number) => a.last('roster').players[id]!.upgrades;
    const take = (upgrade: number): void => [a, b, c].forEach((who) => who.ask({ kind: 'take', upgrade }));
    take(UpgradeId.EpicBoots); // still in the room
    a.ask({ kind: 'start' });
    expect([a, b, c].map((who) => who.last('draft').takeAny)).toEqual([true, false, true]);
    expect(upgradesOf(0)).toEqual([]);
    for (const upgrade of [UpgradeId.EpicBoots, UpgradeId.CommonBoots, UpgradeId.VampiricCloak, 255]) take(upgrade);
    expect([0, 1, 2].map(upgradesOf)).toEqual([[UpgradeId.EpicBoots, UpgradeId.VampiricCloak], [], [UpgradeId.EpicBoots, UpgradeId.VampiricCloak]]);
    expect(a.last('draft').offer!.picksLeft).toBe(2); // they still have their picks
    run(100);
    const before = upgradesOf(0);
    take(UpgradeId.WizardsAmulet); // the round has started
    expect(upgradesOf(0)).toEqual(before);
    expect(errors).toEqual([]);

    const plain = setup(), d = plain.join('moe_dev', 'open:m');
    plain.join('b');
    d.ask({ kind: 'start' });
    d.ask({ kind: 'take', upgrade: UpgradeId.EpicBoots });
    expect(d.last('draft').takeAny).toBe(false);
    expect(d.last('roster').players[0]!.upgrades).toEqual([]);
  });
});
