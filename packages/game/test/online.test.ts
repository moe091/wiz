import { describe, expect, it } from 'vitest';
import {
  AIM_STEPS, ARCANE_TORRENT, Button, shotTick, type Build, NEUTRAL_INPUT, SUBPX, hashConfig, makeConfig, writeConfig, UpgradeId, StatusId, UNTIL_USED, giveStatus, spellOf, statusOf, type PlayerState, type ProjectileState, type ConfigOverrides, type InputFrame, type SimEvent, SLAM, FIREBALL, SpellId, NO_SPELL, SPELLS,
} from '@wiz/sim';
import { ConditionedConnection, LoopbackNetwork, PROTOCOL_VERSION, TEST_LOBBY_ID, encodeServer, type Connection, type LinkConditions, type LoopbackLink } from '@wiz/protocol';
import { level1 } from '@wiz/maps';
import { DropInLobby, GameServer, MatchLobby, freeForAll, shrineBattle } from '@wiz/server';
import { FixedStepper, GameLoop, LobbyClient, type OnlineSession } from '../src/core/index.js';

const FRAME = 1000 / 60;

/** Level 1 with everyone starting side by side, so that they meet. */
const arena = { ...level1, def: { ...level1.def, spawns: [150, 250].map((x) => ({ x: x * SUBPX, y: (1400 - 36) * SUBPX })) } };

/** Moves around on a fixed schedule: runs, jumps, dashes, levitates and throws fireballs (some at its own feet). */
function script(seed: number): () => InputFrame {
  let n = 0;
  return () => {
    const t = n++ + seed * 37;
    let buttons = (t >> 6) % 2 ? Button.Left : Button.Right;
    if (t % 50 < 12) buttons |= Button.Jump;
    if (t % 170 === 0) buttons |= Button.Dash;
    if (t % 300 > 240) buttons |= Button.Levitate;
    if (t % 45 < 3) buttons |= Button.Cast1;
    const aim = (t * 97) % AIM_STEPS;
    return { buttons, aim, viewDelay: 0, pointX: 0, pointY: 0 };
  };
}

/** So that there is more than one slash to look at in a few seconds. */
const QUICK_SLASH = SPELLS.map((s, id) => (id === SpellId.Slash ? { ...s, cooldownTicks: 50 } : s));

/** The cone, which nobody starts with anymore. */
const TORRENT = [SpellId.Fireball, SpellId.ArcaneTorrent];

interface Client {
  lobby: LobbyClient;
  /** The current round's. */
  readonly session: OnlineSession;
  frozen: boolean;
  /** Every event the client delivered to presentation. */
  events: SimEvent[];
}

function openServer(roundTicks?: number, intermissionTicks?: number, config: ConfigOverrides = {}) {
  const server = new GameServer();
  const lobby = server.openLobby(() => new DropInLobby({
    id: TEST_LOBBY_ID, name: 'test', levels: [arena], mode: { ...freeForAll(roundTicks), config }, ...(intermissionTicks ? { intermissionTicks } : {}),
  }));
  return { server, lobby };
}

/** A client that, like the app, switches to each new round as soon as it can be shown. `frame` is null until then. */
function player(connection: Connection, name: string, next: () => InputFrame, now: () => number) {
  let loop: GameLoop | null = null;
  const lobby = new LobbyClient({
    connection, ticket: TEST_LOBBY_ID, name, resolveMap: () => arena.def,
    onRound: (session) => (loop = new GameLoop(session, { sample: () => [next()] }, new FixedStepper(), now)),
  });
  return {
    lobby,
    get session() {
      return lobby.session!;
    },
    /** One rendered frame. */
    frame(): SimEvent[] {
      if (loop) return [...loop.frame(FRAME).events];
      lobby.pump(now());
      return [];
    },
  };
}

/** A lobby plus clients over a simulated network, all on one fake clock (1 ms resolution). */
function world(conditions: LinkConditions, clients = 1, seed = 1, scripts: (() => InputFrame)[] = [], roundTicks?: number, intermissionTicks?: number, config: ConfigOverrides = {}) {
  const net = new LoopbackNetwork(seed);
  const { server, lobby: match } = openServer(roundTicks, intermissionTicks, config);
  let now = 0;
  const links: LoopbackLink[] = [];
  const list: (Client & ReturnType<typeof player>)[] = [];
  for (let i = 0; i < clients; i++) {
    const link = net.connect(conditions);
    links.push(link);
    server.connect(link.server);
    list.push(Object.assign(player(link.client, `c${i}`, scripts[i] ?? script(i), () => now), { frozen: false, events: [] as SimEvent[] }));
  }
  let serverAcc = 0;
  const frameAcc = list.map((_, i) => i * 3); // clients render out of phase with each other and the server
  const run = (ms: number): void => {
    for (let i = 0; i < ms; i++) {
      now++;
      net.update(now);
      if ((serverAcc += 1) >= FRAME) {
        serverAcc -= FRAME;
        server.tick();
      }
      list.forEach((c, k) => {
        if ((frameAcc[k]! += 1) >= FRAME) {
          frameAcc[k]! -= FRAME;
          if (c.frozen) return;
          c.events.push(...c.frame());
        }
      });
    }
  };
  return { net, server, match, clients: list, links, run };
}

describe('OnlineSession over a simulated network', () => {
  it('connects, predicts without mispredictions on a steady link, and settles its input slack', () => {
    const w = world({ latencyMs: 40, jitterMs: 0, loss: 0 });
    w.run(1000);
    const { session } = w.clients[0]!;
    expect(session.ready).toBe(true);
    const before = session.stats.mispredictions;
    w.run(6000);
    expect(session.stats.mispredictions - before).toBe(0);
    expect(Math.abs(session.stats.slack - 2)).toBeLessThan(1.5);
    expect(session.stats.rttMs).toBeGreaterThan(70);
    expect(session.stats.rttMs).toBeLessThan(110);
    // The server really applied our inputs: the player moved.
    expect(w.match.round!.sim.getPlayer(0)!.x).not.toBe(arena.def.spawns[0]!.x);
  });

  it('learns of a status with the hit that gave it, then predicts its effect and its end exactly', () => {
    // Back and forth on the ground, so that running speed is what counts.
    const pace = (): (() => InputFrame) => {
      let n = 0;
      return () => ({ ...NEUTRAL_INPUT, buttons: (n++ >> 5) % 2 ? Button.Left : Button.Right });
    };
    const w = world({ latencyMs: 60, jitterMs: 0, loss: 0 }, 2, 1, [pace(), () => NEUTRAL_INPUT]);
    w.run(4000);
    const { sim } = w.match.round!, victim = sim.getPlayer(0)! as PlayerState, [me, other] = w.clients.map((c) => c.session) as [OnlineSession, OnlineSession];
    victim.upgrades = [UpgradeId.EscapistBoots, UpgradeId.Revenge3];
    w.run(500);
    /** How far (px) our player was from where the server had them, at worst. */
    const worst = (ms: number): number => {
      let px = 0;
      for (let t = 0; t < ms; t += 10) {
        w.run(10);
        px = Math.max(px, me.stats.lastCorrectionPx);
      }
      return px;
    };
    expect(worst(500)).toBe(0);
    const before = me.stats.mispredictions;
    (sim.state.projectiles as ProjectileState[]).push({
      owner: 1, spawnTick: sim.tick, slot: 0, shot: 0, spell: SpellId.Icicles, x: victim.x + 10 * SUBPX, y: victim.y + 18 * SUBPX, vx: 0, vy: 0, age: 0, rewind: 0, charged: 0, hits: [],
    });
    const shift = worst(500);
    expect(shift).toBeGreaterThan(0); // nobody can know of the hit before the server says so
    expect(shift).toBeLessThan(12);
    const ids = [StatusId.Vengeful, StatusId.Fleeing, StatusId.Frozen];
    for (const session of [me, other]) {
      const pose = session.view(1).players.get(0)!;
      expect(ids.map((id) => statusOf(pose.state, id)?.power)).toEqual([30, 35, 30]);
      expect(ids.every((id) => statusOf(pose.state, id)!.until > pose.tick)).toBe(true);
    }
    expect(worst(5000)).toBe(0); // all three have run out by now
    expect(victim.statuses).toEqual([]);
    expect(me.stats.mispredictions).toBe(before);
  });

  it('stays in sync through 10% loss and 30 ms jitter', () => {
    const w = world({ latencyMs: 50, jitterMs: 30, loss: 0.1 }, 1, 7);
    w.run(3000); // connect and let the clock settle
    const { session } = w.clients[0]!;
    const missed0 = w.match.clientStats()[0]!.missed, tick0 = w.match.round!.sim.tick;
    const mis0 = session.stats.mispredictions, snaps0 = session.stats.snapshots;
    w.run(10_000);
    expect(session.ready).toBe(true);
    const missed = w.match.clientStats()[0]!.missed - missed0;
    expect(missed / (w.match.round!.sim.tick - tick0)).toBeLessThan(0.02); // redundancy + jitter margin absorb it
    expect((session.stats.mispredictions - mis0) / (session.stats.snapshots - snaps0)).toBeLessThan(0.03);
    expect(session.stats.targetSlack).toBeGreaterThan(2); // adapted to the jitter
  });

  it('drawn spells: predicted exactly for the one drawing, and seen by the others while being drawn', () => {
    let n = 0;
    const artist = (): InputFrame => {
      const t = n++ % 400;
      return { ...NEUTRAL_INPUT, buttons: t < 40 ? Button.Cast2 : 0, pointX: 200 + t * 12, pointY: 1100 - ((t * 7) % 90) };
    };
    const w = world({ latencyMs: 60, jitterMs: 0, loss: 0 }, 2, 4, [artist, () => NEUTRAL_INPUT], undefined, undefined, { loadout: [SpellId.Fireball, SpellId.Icicles] });
    w.run(2000);
    const [a, b] = [w.clients[0]!, w.clients[1]!];
    const id = a.session.localPlayerIds[0]!;
    const wrong = a.session.stats.mispredictions;
    let drawing = 0, spikes = 0;
    const drops = [new Map<string, string>(), new Map<string, string>()];
    for (let i = 0; i < 900; i++) {
      w.run(16);
      [a, b].forEach((c, k) => {
        const view = c.session.view(1);
        for (const s of view.strokes) {
          expect(s.owner).toBe(id);
          if (s.sinceCast > 12) drops[k]!.set(s.key, JSON.stringify(s.drops)); // settled by now
          if (k === 1 && s.sinceCast < 0) drawing++;
        }
        if (k === 1) spikes = Math.max(spikes, view.projectiles.length);
      });
    }
    expect(a.session.stats.mispredictions).toBe(wrong);
    expect(drops[0]!.size).toBeGreaterThanOrEqual(2);
    expect([...drops[1]!]).toEqual([...drops[0]!]); // both see the spikes coming in the same places
    expect(drawing).toBeGreaterThan(20);
    expect(spikes).toBeGreaterThan(3);
    expect(a.events.filter((e) => e.type === 'cast' && e.other === 1).length).toBeGreaterThanOrEqual(2);
  });

  it('channeled spells: predicted exactly, the same cone on every screen, and still small when the news arrives', () => {
    let n = 0;
    const caster = (): InputFrame => {
      const t = n++ % 260; // starts it on the run; ends it by letting go, or by running on
      const held = t > 40 && t < (n % 520 < 260 ? 110 : 160), run = t < 60 ? Button.Right : t > 150 && t < 215 ? Button.Left : 0;
      return { ...NEUTRAL_INPUT, buttons: (held ? Button.Cast2 : 0) | run, aim: 0, pointX: 300 + (t % 7) * 30, pointY: 1250 + (t % 5) * 20 };
    };
    const w = world({ latencyMs: 40, jitterMs: 0, loss: 0 }, 2, 4, [caster, () => NEUTRAL_INPUT], undefined, undefined, { loadout: TORRENT });
    w.run(2000);
    const [a, b] = w.clients, before = a!.session.stats.mispredictions, id = a!.session.localPlayerIds[0]!;
    const cones = [new Map<string, string>(), new Map<string, string>()], first = new Map<string, number>();
    for (let i = 0; i < 1500; i++) {
      w.run(16);
      [a!, b!].forEach((c, k) => {
        for (const f of c.session.view(1).fields) {
          expect(f.owner).toBe(id);
          if (k === 1 && !first.has(f.key)) first.set(f.key, f.reach);
          cones[k]!.set(f.key, [f.x, f.y, f.dirX, f.dirY].join());
        }
      });
    }
    expect(a!.session.stats.mispredictions).toBe(before);
    expect(cones[1]!.size).toBeGreaterThan(3);
    for (const [key, cone] of [...cones[1]!].slice(1)) expect(cones[0]!.get(key)).toBe(cone); // the first may have begun before we looked
    for (const reach of [...first.values()].slice(1)) expect(reach).toBeLessThan(108); // of 180: before it first hurts
  });

  it('a channeled spell only hurts those who are in it on their own screen', () => {
    let n = 0, m = 0;
    const caster = (): InputFrame => ({ ...NEUTRAL_INPUT, buttons: n++ % 120 < 58 ? Button.Cast2 : 0, pointX: 215, pointY: 1382 }); // too short for a blast, which would throw them out
    const runner = (): InputFrame => ({ ...NEUTRAL_INPUT, buttons: (m++ >> 5) % 2 ? Button.Left : Button.Right }); // in and out of it
    const w = world({ latencyMs: 40, jitterMs: 0, loss: 0 }, 2, 4, [caster, runner], undefined, undefined, { loadout: TORRENT, player: { spawnProtectTicks: 0, maxHp: 5000 } });
    w.run(2000);
    const { sim } = w.match.round!, step = sim.step.bind(sim), a = w.clients[0]!, b = w.clients[1]!, victim = b.session.localPlayerIds[0]!, hits: number[] = [];
    (sim.getPlayer(a.session.localPlayerIds[0]!) as PlayerState).x = 150 * SUBPX; // whoever got through first is on the left
    (sim.getPlayer(victim) as PlayerState).x = 250 * SUBPX;
    sim.step = () => {
      const events = step();
      for (const e of events) if (e.type === 'hit' && e.player === victim) hits.push(e.tick);
      return events;
    };
    /** By tick: how far inside the cone the victim was on their screen (px, less than 0: outside). */
    const inside = new Map<number, number>();
    for (let i = 0; i < 9000; i++) {
      w.run(4);
      const view = b.session.view(1), f = view.fields[0], me = view.players.get(victim)!;
      if (!f) continue;
      inside.set(view.tick, Math.min(f.x + f.reach - me.x, me.x + 20 - f.x)); // it opens to the right, along the ground
    }
    expect(hits.length).toBeGreaterThan(30);
    const known = hits.filter((t) => inside.has(t));
    expect(known.length).toBeGreaterThan(hits.length * 0.9);
    for (const t of known) expect(inside.get(t)!, `tick ${t}`).toBeGreaterThan(-0.5);
  });

  it('the blast of a channeled spell throws people at the same moment on their own screen as on the server', () => {
    let n = 0;
    const caster = (): InputFrame => ({ ...NEUTRAL_INPUT, buttons: n++ % 200 < 70 ? Button.Cast2 : 0, pointX: 215, pointY: 1382 });
    const w = world({ latencyMs: 50, jitterMs: 0, loss: 0 }, 2, 4, [caster, () => NEUTRAL_INPUT], undefined, undefined, { loadout: TORRENT, player: { spawnProtectTicks: 0, maxHp: 5000 } });
    w.run(1000);
    const { sim } = w.match.round!, step = sim.step.bind(sim), [a, b] = w.clients, victim = b!.session.localPlayerIds[0]!, blasts: number[] = [];
    const place = (): void => {
      (sim.getPlayer(a!.session.localPlayerIds[0]!) as PlayerState).x = 150 * SUBPX;
      (sim.getPlayer(victim) as PlayerState).x = 270 * SUBPX;
    };
    place();
    sim.step = () => {
      const events = step();
      if (events.some((e) => e.type === 'hit' && e.player === victim && e.value === ARCANE_TORRENT.splashDamage)) blasts.push(sim.tick);
      if (blasts.length > 0 && sim.tick === blasts.at(-1)! + 60) place(); // back into it
      return events;
    };
    /** Tick at which the victim's own game first shows them flying, for each blast. */
    const thrown: number[] = [];
    let still = true;
    for (let i = 0; i < 4000; i++) {
      w.run(4);
      const view = b!.session.view(1), flying = view.players.get(victim)!.state.vx > 300;
      if (flying && still) thrown.push(view.tick);
      still = !flying;
    }
    expect(blasts.length).toBeGreaterThan(2);
    for (const t of blasts.slice(1, -1)) expect(Math.min(...thrown.map((s) => Math.abs(s - t)))).toBeLessThanOrEqual(1);
  });

  it('a beam is predicted exactly for its caster, and only hurts others when they are in it on their own screen', () => {
    let n = 0;
    // Swings it up and down past somebody 400 px away, changing direction at once as nobody could follow smoothly.
    const caster = (): InputFrame => ({ ...NEUTRAL_INPUT, buttons: n++ % 250 < 180 ? Button.Cast2 : 0, aim: (Math.floor(n / 37) % 2 ? 0 : AIM_STEPS - 170) });
    const w = world({ latencyMs: 40, jitterMs: 5, loss: 0 }, 2, 4, [caster, () => NEUTRAL_INPUT], undefined, undefined, { loadout: [SpellId.Fireball, SpellId.ArcaneLaser], player: { spawnProtectTicks: 0, maxHp: 5000 } });
    w.run(2000);
    const { sim } = w.match.round!, step = sim.step.bind(sim), [a, b] = w.clients, victim = b!.session.localPlayerIds[0]!, hits: number[] = [];
    (sim.getPlayer(a!.session.localPlayerIds[0]!) as PlayerState).x = 2260 * SUBPX;
    (sim.getPlayer(victim) as PlayerState).x = 2660 * SUBPX; // flat ground
    w.run(1000);
    const before = a!.session.stats.mispredictions;
    sim.step = () => {
      const events = step();
      for (const e of events) if (e.type === 'hit' && e.player === victim) hits.push(e.tick);
      return events;
    };
    /** By tick: how far the victim was from the edge of the beam on their own screen (px, 0 or less: in it). */
    const away = new Map<number, number>();
    let turned = 0;
    for (let i = 0; i < 6000; i++) {
      w.run(4);
      const mine = a!.session.view(1).fields[0];
      if (mine) turned = Math.max(turned, Math.abs(mine.dirY));
      const view = b!.session.view(1), f = view.fields[0], me = view.players.get(victim)!;
      if (!f) continue;
      const at = f.y + (f.dirY / f.dirX) * (me.x + 10 - f.x); // the middle of the beam where they stand
      away.set(view.tick, Math.max(me.y - at, at - me.y - 36) - f.width / 2);
    }
    expect(a!.session.stats.mispredictions).toBe(before);
    expect(turned).toBeGreaterThan(0.1);
    expect(hits.length).toBeGreaterThan(25);
    const known = hits.filter((t) => away.has(t)).map((t) => away.get(t)!);
    expect(known.length).toBeGreaterThan(hits.length * 0.9);
    expect(Math.max(...known)).toBeLessThanOrEqual(1);
  });

  it('slash: predicted exactly by its caster, parries what they see on their screen, without an explosion there', () => {
    let n = 0, slashing = false, throwing = false;
    const caster = (): InputFrame => ({ ...NEUTRAL_INPUT, buttons: slashing ? Button.Cast2 : 0, aim: 0 });
    const thrower = (): InputFrame => ({ ...NEUTRAL_INPUT, buttons: throwing && n++ % 60 < 2 ? Button.Cast1 : 0, aim: AIM_STEPS / 2 });
    const w = world({ latencyMs: 50, jitterMs: 3, loss: 0 }, 2, 4, [caster, thrower], undefined, undefined, { spells: QUICK_SLASH, player: { spawnProtectTicks: 0, maxHp: 5000 } });
    w.run(2000);
    const { sim } = w.match.round!, [a, b] = w.clients, me = a!.session.localPlayerIds[0]!, them = b!.session.localPlayerIds[0]!;
    (sim.getPlayer(me) as PlayerState).x = 2260 * SUBPX;
    (sim.getPlayer(them) as PlayerState).x = 2500 * SUBPX; // close enough for a level fireball
    w.run(1000);
    const before = a!.session.stats.mispredictions, hp = sim.getPlayer(me)!.hp;
    for (const c of [a!, b!]) c.events.length = 0;
    throwing = true;
    let parries = 0, last = '';
    for (let i = 0; i < 3000; i++) {
      w.run(4);
      // Pressed when the fireball looks about 110 px away.
      const view = a!.session.view(1), x = view.players.get(me)!.x + 10;
      slashing = view.projectiles.some((q) => q.state.owner === them && q.x - x > 60 && q.x - x < 120);
      const now = sim.getPlayer(me)!.parried.join();
      if (now && now !== last) parries++;
      last = now;
    }
    expect(parries).toBeGreaterThan(8);
    expect(sim.getPlayer(me)!.hp).toBe(hp);
    expect(a!.session.stats.mispredictions).toBe(before);
    expect(a!.events.filter((e) => e.type === 'explode')).toEqual([]);
    // The thrower may be shown one: their game predicts the hit before it can know of the slash. Both are told of every
    // parry, once, and with what it takes to find that explosion.
    for (const c of [a!, b!]) {
      const told = c.events.filter((e) => e.type === 'parry');
      expect(told.length).toBeGreaterThanOrEqual(parries - 1); // the last may still be on its way
      expect(told.length).toBeLessThanOrEqual(parries + 1);
      expect(new Set(told.map((e) => e.value)).size).toBe(told.length);
      expect(told.every((e) => e.player === me && e.other === them)).toBe(true);
      for (const x of c.events.filter((e) => e.type === 'explode')) {
        const end = told.find((e) => e.value === x.value);
        expect(end).toBeDefined();
        expect(end!.tick - x.tick).toBeLessThan(15);
      }
    }
  });

  it('a charged fireball looks charged to everybody, and is predicted exactly by its caster', () => {
    let casting = false;
    const w = world({ latencyMs: 50, jitterMs: 3, loss: 0 }, 2, 4, [() => ({ ...NEUTRAL_INPUT, buttons: casting ? Button.Cast1 : 0, aim: 0 }), () => NEUTRAL_INPUT], undefined, undefined, { player: { spawnProtectTicks: 0 } });
    w.run(2000);
    const { sim } = w.match.round!, [a, b] = w.clients, me = a!.session.localPlayerIds[0]!, them = b!.session.localPlayerIds[0]!;
    (sim.getPlayer(me) as PlayerState).x = 2260 * SUBPX;
    (sim.getPlayer(them) as PlayerState).x = 2600 * SUBPX;
    giveStatus(sim.getPlayer(me) as PlayerState, { status: StatusId.Charged, ticks: UNTIL_USED, power: 1 }, sim.tick);
    w.run(1000);
    for (const c of [a!, b!]) {
      expect(statusOf(c.session.view(1).players.get(me)!.state, StatusId.Charged)).toBeDefined();
      c.events.length = 0;
    }
    const before = a!.session.stats.mispredictions, seen = [0, 0];
    casting = true;
    for (let i = 0; i < 300; i++) {
      w.run(4);
      if (i === 10) casting = false;
      [a!, b!].forEach((c, k) => c.session.view(1).projectiles.forEach((q) => {
        expect(q.state.charged).toBe(1);
        expect(q.def!.directDamage).toBe(25);
        seen[k]!++;
      }));
    }
    expect(Math.min(...seen)).toBeGreaterThan(10);
    expect(a!.session.stats.mispredictions).toBe(before);
    for (const c of [a!, b!]) {
      expect(c.events.filter((e) => e.type === 'explode').map((e) => e.charged)).toEqual([true]);
      expect(statusOf(c.session.view(1).players.get(me)!.state, StatusId.Charged)).toBeUndefined();
    }
    expect(sim.getPlayer(them)!.hp).toBe(75);
  });

  it('slash: its victim is stopped with little to correct', () => {
    let n = 0;
    const caster = (): InputFrame => ({ ...NEUTRAL_INPUT, buttons: n++ % 80 === 0 ? Button.Cast2 : 0, aim: 0 });
    const w = world({ latencyMs: 40, jitterMs: 3, loss: 0 }, 2, 4, [caster, () => ({ ...NEUTRAL_INPUT, buttons: Button.Left })], undefined, undefined, { spells: QUICK_SLASH, player: { spawnProtectTicks: 0, maxHp: 5000 } });
    w.run(2000);
    const { sim } = w.match.round!, [a, b] = w.clients, me = a!.session.localPlayerIds[0]!, them = b!.session.localPlayerIds[0]!;
    let hits = 0, worst = 0, hp = 5000;
    for (let i = 0; i < 2500; i++) {
      if (i % 330 === 0) {
        (sim.getPlayer(me) as PlayerState).x = 2260 * SUBPX;
        (sim.getPlayer(them) as PlayerState).x = 2500 * SUBPX;
        w.run(200); // that correction is ours
      }
      w.run(4);
      worst = Math.max(worst, b!.session.stats.lastCorrectionPx);
      if (sim.getPlayer(them)!.hp < hp) hits++;
      hp = sim.getPlayer(them)!.hp;
    }
    expect(hits).toBeGreaterThan(3);
    expect(worst).toBeLessThan(40);
  });

  it('spells in the last slots are predicted exactly, both at once', () => {
    let n = 0;
    const caster = (): InputFrame => {
      const t = n++ % 300; // draws with one while throwing with the other
      const buttons = (t % 60 < 3 ? Button.Cast3 : 0) | (t > 20 && t < 60 ? Button.Cast5 : 0) | (t % 100 < 40 ? Button.Right : Button.Left);
      return { ...NEUTRAL_INPUT, buttons, aim: (t * 37) % AIM_STEPS, pointX: 200 + t * 9, pointY: 1100 };
    };
    const loadout = [NO_SPELL, NO_SPELL, SpellId.Fireball, NO_SPELL, SpellId.Icicles];
    const w = world({ latencyMs: 60, jitterMs: 0, loss: 0 }, 1, 4, [caster], undefined, undefined, { loadout });
    w.run(2000);
    const [a] = w.clients, before = a!.session.stats.mispredictions;
    w.run(12_000);
    expect(a!.session.stats.mispredictions).toBe(before);
    const casts = a!.events.filter((e) => e.type === 'cast').map((e) => e.other);
    expect(casts.filter((id) => id === SpellId.Fireball).length).toBeGreaterThan(8);
    expect(casts.filter((id) => id === SpellId.Icicles).length).toBeGreaterThanOrEqual(2);
    expect(w.match.round!.sim.state.players[0]).toMatchObject({ spell2: SpellId.Fireball, spell4: SpellId.Icicles });
  });

  it('slams are predicted exactly, seen by the others, and hit whom their caster saw below them', () => {
    let n = 0;
    // Up beside the other player, over them, and down.
    const slammer = (): InputFrame => {
      const t = n++ % 420;
      return { ...NEUTRAL_INPUT, buttons: (t < 45 ? Button.Jump : 0) | (t === 45 || t === 46 ? Button.Cast3 : 0) | (t > 200 && t < 215 ? Button.Left : t > 300 && t < 315 ? Button.Right : 0) };
    };
    const w = world({ latencyMs: 60, jitterMs: 5, loss: 0.02 }, 2, 4, [slammer, () => NEUTRAL_INPUT], undefined, undefined, { loadout: [SpellId.Fireball, SpellId.Icicles, SpellId.Slam], player: { spawnProtectTicks: 0 } });
    w.run(1500);
    const { sim } = w.match.round!, [a, b] = w.clients, [me, other] = w.clients.map((c) => c.session.localPlayerIds[0]!) as [number, number]; // whoever got through first is 0
    const victim = sim.getPlayer(other)! as PlayerState, before = a!.session.stats.mispredictions, snaps = a!.session.stats.snapshots;
    victim.x = sim.getPlayer(me)!.x + 4 * SUBPX;
    let falling = 0;
    const landed = new Set<number>();
    for (let i = 0; i < 1200; i++) {
      w.run(16);
      const { state } = b!.session.view(1).players.get(me)!; // as the other one sees them
      if (state.slamSlot >= 0) falling++;
      else if (state.slamTick >= 0) landed.add(state.slamTick);
    }
    expect((a!.session.stats.mispredictions - before) / (a!.session.stats.snapshots - snaps)).toBeLessThan(0.01);
    expect(falling).toBeGreaterThan(15);
    expect(landed.size).toBeGreaterThanOrEqual(2);
    expect(victim.lastHitBy).toBe(me);
    const hits = b!.events.filter((e) => e.type === 'hit' && e.player === other).map((e) => e.value);
    expect(hits).toContain(SLAM.directDamage);
    expect(b!.events.filter((e) => e.type === 'explode')).toEqual([]); // the wave is drawn from state
  });

  it('tells of hits that were blocked: once, to everybody, and without damage', () => {
    const w = world({ latencyMs: 60, jitterMs: 5, loss: 0.02 }, 2, 4, [() => NEUTRAL_INPUT, () => NEUTRAL_INPUT], undefined, undefined, { player: { spawnProtectTicks: 0 } });
    w.run(1500);
    const { sim } = w.match.round!, victim = sim.getPlayer(0)! as PlayerState, { hp } = victim;
    victim.statuses = [{ id: StatusId.Immune, until: sim.tick + 60, power: 1 }];
    sim.state.projectiles.push({ owner: 1, spawnTick: sim.tick, slot: 0, shot: 0, spell: SpellId.Fireball, x: victim.x, y: victim.y, vx: 0, vy: 0, age: 0, rewind: 0, charged: 0, hits: [] });
    w.run(1500);
    for (const c of w.clients) {
      expect(c.events.filter((e) => e.type === 'blocked').map((e) => [e.player, e.other])).toEqual([[0, 1]]);
      expect(c.events.filter((e) => e.type === 'hit')).toEqual([]);
    }
    expect(victim.hp).toBe(hp);
  });

  it('changed spells are predicted exactly, and everybody sees them as they are', () => {
    let n = 0;
    const caster = (): InputFrame => {
      const t = n++ % 300;
      const buttons = (t % 60 < 3 ? Button.Cast1 : 0) | (t > 20 && t < 60 ? Button.Cast2 : 0) | (t % 100 < 40 ? Button.Right : Button.Left);
      return { ...NEUTRAL_INPUT, buttons, aim: t < 150 ? AIM_STEPS / 4 : (t * 37) % AIM_STEPS, pointX: 200 + t * 9, pointY: 1100 }; // first at its feet: thrown by its own fire
    };
    const w = world({ latencyMs: 60, jitterMs: 0, loss: 0 }, 2, 4, [caster, () => NEUTRAL_INPUT], undefined, undefined, { loadout: [SpellId.Fireball, SpellId.Icicles] });
    w.run(1500);
    w.match.round!.sim.state.players[0]!.upgrades = [UpgradeId.SplitFire, UpgradeId.Hail];
    w.run(1000);
    const [a, b] = w.clients, before = a!.session.stats.mispredictions;
    let ice = 0, fire = 0;
    for (let i = 0; i < 700; i++) {
      w.run(16);
      const { projectiles } = b!.session.view(1);
      ice = Math.max(ice, projectiles.filter((q) => q.state.spell === SpellId.Icicles).length);
      const balls = projectiles.filter((q) => q.state.spell === SpellId.Fireball);
      fire = Math.max(fire, balls.length);
      for (const q of balls) expect(q.size).toBe(FIREBALL.size / SUBPX / 2);
    }
    expect(ice).toBeGreaterThan(6); // those over a platform break sooner
    expect(fire).toBe(3);
    expect(a!.session.stats.mispredictions).toBe(before);
  });

  it.each<[string, Build]>([['', []], [' (Hail)', [UpgradeId.Hail]]])('spikes that hit the moment they appear break once on every screen%s', (_, upgrades) => {
    let n = 0;
    const artist = (): InputFrame => {
      const t = n++ % 420; // right across the other player, who stands at 250
      return { ...NEUTRAL_INPUT, buttons: t > 60 && t < 80 ? Button.Cast2 : 0, pointX: 190 + Math.max(0, t - 60) * 7, pointY: 1382 };
    };
    const w = world({ latencyMs: 60, jitterMs: 0, loss: 0 }, 2, 4, [artist, () => NEUTRAL_INPUT], undefined, undefined, { loadout: [SpellId.Fireball, SpellId.Icicles] });
    const real = new Set<string>();
    const sim = w.match.round!.sim, step = sim.step.bind(sim);
    sim.step = () => {
      for (const p of sim.state.players) p.upgrades = upgrades;
      const events = step();
      for (const e of events) if (e.type === 'explode') real.add(`${e.player}:${e.value}`);
      return events;
    };
    w.run(16_000);
    expect(real.size).toBeGreaterThan(3);
    for (const c of w.clients) {
      const seen = c.events.filter((e) => e.type === 'explode').map((e) => `${e.player}:${e.value}`);
      expect(seen.filter((k) => real.has(k)).sort()).toEqual([...real].sort());
      expect(new Set(seen).size).toBe(seen.length);
    }
  });

  it('draws remote players from snapshots, behind the server', () => {
    const w = world({ latencyMs: 30, jitterMs: 5, loss: 0 }, 2);
    w.run(3000);
    const [a] = w.clients;
    const view = a!.session.view(1);
    expect([...view.players.keys()].sort()).toEqual([0, 1]);
    const drawn = view.players.get(1)!;
    const server = w.match.round!.sim.getPlayer(1)!;
    // Shown in the past, but no more than this link needs.
    expect(a!.session.stats.remoteDelay).toBeGreaterThanOrEqual(0);
    expect(a!.session.stats.remoteDelay).toBeLessThan(2);
    // Fireball knockback makes players fast; a few ticks behind can be over 100 px.
    expect(Math.abs(drawn.x - server.x / SUBPX)).toBeLessThan(160);
  });

  it('recovers when the client stalls (tab in the background)', () => {
    const w = world({ latencyMs: 40, jitterMs: 0, loss: 0 });
    w.run(1000);
    const c = w.clients[0]!;
    c.frozen = true;
    w.run(2000);
    c.frozen = false;
    w.run(2000);
    expect(c.session.ready).toBe(true);
    expect(c.session.stats.resyncs).toBeGreaterThanOrEqual(1);
    expect(c.session.stats.lead).toBeGreaterThan(0);
  });

  it('recovers from a short freeze without its next inputs being late', () => {
    const w = world({ latencyMs: 75, jitterMs: 20, loss: 0.05 }, 1, 4);
    w.run(4000);
    const c = w.clients[0]!, { stats } = c.session;
    const before = { ...stats };
    for (let i = 0; i < 4; i++) {
      c.frozen = true;
      w.run(380); // about what building a level takes
      c.frozen = false;
      w.run(2500);
    }
    expect(stats.resyncs - before.resyncs).toBe(4);
    expect(stats.mispredictions - before.mispredictions).toBeLessThanOrEqual(4);
    expect(stats.targetSlack).toBeLessThanOrEqual(before.targetSlack + 1); // it didn't take the freeze for jitter
    expect(Math.abs(stats.rttMs - before.rttMs)).toBeLessThan(25);
  });

  it('adapts at once when the connection gets slower mid-game', () => {
    const w = world({ latencyMs: 30, jitterMs: 5, loss: 0 }, 1, 6);
    w.run(4000);
    const { stats } = w.clients[0]!.session;
    const before = stats.mispredictions;
    w.links[0]!.setConditions({ latencyMs: 90, jitterMs: 5, loss: 0 });
    w.run(5000);
    expect(stats.skips).toBe(1);
    // Inputs already on their way are late whatever we do: about a round trip's worth, plus the few it takes to be sure.
    expect(stats.mispredictions - before).toBeLessThan(25);
  });

  it.each<[string, 'up' | 'down' | 'both', number, number]>([
    ['both ways, long', 'both', 2500, 0.12], ['both ways', 'both', 1500, 0.12], ['both ways, clearing fast', 'both', 1000, 0.5],
    ['ours only, long', 'up', 2500, 0.12], ['ours only', 'up', 1000, 0.12], ['theirs only', 'down', 2000, 0.12],
  ])('is itself again soon after the connection stalled: %s', (_, direction, ms, drainPerMs) => {
    const w = world({ latencyMs: 20, jitterMs: 3, loss: 0 }, 1, 6);
    w.run(5000);
    const { stats } = w.clients[0]!.session, before = { ...stats }, sent = 0.0625; // packets per ms: ours, and the snapshots
    w.links[0]!.stall({ ms, drainPerMs, direction });
    w.run(ms + (ms * sent) / (drainPerMs - sent)); // until the backlog has cleared
    w.run(1000);
    expect(stats.skips).toBe(before.skips); // what was late was old, not the connection slower
    expect(stats.lead).toBeLessThan(before.lead + 4);
    expect(stats.targetSlack).toBeLessThanOrEqual(before.targetSlack + 2);
    const missed = w.match.clientStats()[0]!.missed, wrong = stats.mispredictions;
    w.run(4000);
    expect(w.match.clientStats()[0]!.missed - missed).toBeLessThan(3);
    expect(stats.mispredictions - wrong).toBeLessThan(5);
  });

  it("doesn't wait for a backlog that takes ages to clear, but gets ahead of it", () => {
    const w = world({ latencyMs: 20, jitterMs: 3, loss: 0 }, 1, 6);
    w.run(5000);
    const { stats } = w.clients[0]!.session, { lead } = stats;
    w.links[0]!.stall({ ms: 2500, drainPerMs: 0.075, direction: 'up' }); // clears after 12.5 s
    w.run(15_000);
    expect(stats.skips).toBeGreaterThan(0);
    expect(w.match.clientStats()[0]!.missed).toBeLessThan(600); // all that time would be 900
    w.run(10_000);
    expect(stats.lead).toBeLessThan(lead + 4);
  });

  it.each(['up', 'down', 'both'] as const)('says so while the connection stalls (%s), and only then', (direction) => {
    const w = world({ latencyMs: 80, jitterMs: 30, loss: 0.1 }, 1, 6);
    const { lobby } = w.clients[0]!;
    for (let i = 0; i < 100; i++) {
      w.run(100);
      expect(lobby.connectionTrouble).toBe(false);
    }
    w.links[0]!.stall({ ms: 1500, drainPerMs: 0.5, direction });
    w.run(800);
    expect(lobby.connectionTrouble).toBe(true);
    w.run(5000);
    expect(lobby.connectionTrouble).toBe(false);
  });

  it("doesn't blame the connection for a freeze of our own, or for the break between rounds", () => {
    const w = world({ latencyMs: 80, jitterMs: 10, loss: 0 }, 1, 6, [], 5 * 60, 3 * 60);
    const c = w.clients[0]!;
    w.run(2000);
    c.frozen = true;
    w.run(1500);
    c.frozen = false;
    for (let i = 0; i < 100; i++) {
      w.run(100);
      expect(c.lobby.connectionTrouble).toBe(false);
    }
  });

  it('returns from too far ahead within seconds, when a connection that was slow is fast again', () => {
    const w = world({ latencyMs: 20, jitterMs: 3, loss: 0 }, 1, 6);
    w.run(4000);
    const { stats } = w.clients[0]!.session, { lead } = stats;
    w.links[0]!.setConditions({ latencyMs: 420, jitterMs: 3, loss: 0 });
    w.run(4000);
    expect(stats.lead).toBeGreaterThan(lead + 40); // that far ahead, or everything we do would be late
    w.links[0]!.setConditions({ latencyMs: 20, jitterMs: 3, loss: 0 });
    w.run(6000);
    expect(stats.lead).toBeLessThan(lead + 5);
  });

  it('sends its view delay, so the server knows how far to rewind its hits', () => {
    const w = world({ latencyMs: 50, jitterMs: 0, loss: 0 });
    w.run(3000);
    const server = w.match.round!.sim.getPlayer(0)!;
    const { stats } = w.clients[0]!.session;
    // Lead (~ one-way latency + slack) plus interpolation delay, in ticks.
    expect(server.viewDelay).toBeGreaterThan(4);
    expect(server.viewDelay).toBeLessThan(stats.lead + 8);
  });

  it('fights: hits land, damage and deaths are authoritative and delivered once', () => {
    // One player stands still; the other throws fireballs at it.
    let n = 0; // fires both ways, so it hits whichever side the victim spawned on
    const shooter = (): InputFrame => ({ buttons: Button.Cast1, aim: (n++ >> 5) % 2 ? AIM_STEPS / 2 : 0, viewDelay: 0, pointX: 0, pointY: 0 });
    const idle = (): InputFrame => NEUTRAL_INPUT;
    const w = world({ latencyMs: 40, jitterMs: 5, loss: 0 }, 2, 3, [shooter, idle]);
    w.run(15_000); // mana limits the fire rate: long enough for a kill
    const [a, b] = w.clients;
    // Ids follow the order the hellos arrived in, which jitter can swap.
    const shooterId = a!.session.localPlayerIds[0]!, victimId = b!.session.localPlayerIds[0]!;
    expect(w.match.round!.sim.getPlayer(victimId)!.deaths).toBeGreaterThan(0);
    // Both sides see the authoritative hits, deaths and respawns, each once.
    for (const c of [a!, b!]) {
      const hits = c.events.filter((e) => e.type === 'hit' && e.player === victimId);
      expect(hits.length).toBeGreaterThan(0);
      expect(hits.every((e) => e.other === shooterId && e.value > 0)).toBe(true);
      expect(c.events.some((e) => e.type === 'death' && e.player === victimId)).toBe(true);
      const keys = c.events.map((e) => `${e.tick}:${e.type}:${e.player}:${e.x}:${e.y}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
    // Explosions/hits from the shooter's own prediction show up for the shooter immediately.
    expect(a!.events.some((e) => e.type === 'cast' && e.player === shooterId)).toBe(true);
    expect(a!.session.stats.mispredictions).toBeLessThan(a!.session.stats.snapshots * 0.05);
  });

  it.each<[string, Build]>([
    ['', []], [' with Split Fire and Shatter', [UpgradeId.SplitFire, UpgradeId.Shatter]],
  ])('shows every explosion once, on players too, for the caster and for others%s', (_, upgrades) => {
    // Everyone strafes and shoots sideways, so shots hit moving players whose position clients can only guess.
    const strafe = (phase: number): (() => InputFrame) => {
      let t = phase;
      return () => {
        t++;
        const right = t % 50 < 25;
        return { buttons: (right ? Button.Right : Button.Left) | Button.Cast1, aim: t % 100 < 50 ? 0 : AIM_STEPS / 2, viewDelay: 0, pointX: 0, pointY: 0 };
      };
    };
    const w = world({ latencyMs: 50, jitterMs: 10, loss: 0.03 }, 3, 11, [strafe(0), strafe(17), strafe(31)]);
    const { sim, scoreboard } = w.match.round!, real: SimEvent[] = [];
    const apply = scoreboard.apply.bind(scoreboard);
    scoreboard.apply = (events) => {
      real.push(...events);
      apply(events);
    };
    w.run(1500);
    for (const p of sim.state.players) p.upgrades = upgrades;
    const from = sim.tick, damage = spellOf(sim.config, { upgrades }, SpellId.Fireball)!.directDamage;
    for (let i = 0; i < 12; i++) {
      // Back together: knockback drives them apart.
      sim.state.players.forEach((p, k) => Object.assign(p, { x: (400 + k * 90) * SUBPX, y: 1200 * SUBPX, vx: 0, vy: 0 }));
      w.run(1000);
    }
    const to = sim.tick - 60;
    w.run(1500);
    const id = (e: SimEvent): string => `${e.player}:${e.value}`;
    expect(real.filter((e) => e.type === 'hit' && e.value === damage).length).toBeGreaterThan(10);
    const truth = new Set(real.filter((e) => e.type === 'explode' && shotTick(e.value) > from && shotTick(e.value) < to).map(id));
    expect(truth.size).toBeGreaterThan(30);
    for (const c of w.clients) {
      const shown = c.events.filter((e) => e.type === 'explode' && shotTick(e.value) > from && shotTick(e.value) < to).map(id);
      const missing = [...truth].filter((k) => !shown.includes(k));
      const repeats = shown.length - new Set(shown).size;
      expect(missing.length).toBeLessThanOrEqual(truth.size * 0.02);
      expect(repeats).toBeLessThanOrEqual(truth.size * 0.1);
    }
  });

  it('plays over a real link with simulated lag added on top (?server=…&rtt=…)', () => {
    const net = new LoopbackNetwork(); // the "real" link: instant, like a LAN
    const { server, lobby: match } = openServer();
    const link = net.connect();
    server.connect(link.server);
    let now = 0;
    const conn = new ConditionedConnection(link.client, { up: { latencyMs: 60, jitterMs: 15, loss: 0.05 }, seed: 3 }, now);
    const client = player(conn, 'c', script(0), () => now);
    let serverAcc = 0, frameAcc = 0, mis0 = 0, snaps0 = 0;
    for (let i = 0; i < 13_000; i++) {
      if (i === 3000) [mis0, snaps0] = [client.session.stats.mispredictions, client.session.stats.snapshots]; // after settling
      now++;
      conn.update(now);
      net.update(now);
      if ((serverAcc += 1) >= FRAME) {
        serverAcc -= FRAME;
        server.tick();
      }
      if ((frameAcc += 1) >= FRAME) {
        frameAcc -= FRAME;
        client.frame();
      }
    }
    const { session } = client;
    expect(session.ready).toBe(true);
    expect(session.stats.rttMs).toBeGreaterThan(115); // 2 × 60 ms, plus jitter
    expect(session.stats.rttMs).toBeLessThan(160);
    expect((session.stats.mispredictions - mis0) / (session.stats.snapshots - snaps0)).toBeLessThan(0.03);
    expect(match.round!.sim.getPlayer(0)!.x).not.toBe(arena.def.spawns[0]!.x);
  });

  it('refuses a server whose config does not match its hash', () => {
    const net = new LoopbackNetwork();
    const link = net.connect();
    const lobby = new LobbyClient({ connection: link.client, ticket: TEST_LOBBY_ID, name: 'c', resolveMap: () => arena.def });
    const cfg = makeConfig();
    link.server.send(encodeServer({ type: 'welcome', protocol: PROTOCOL_VERSION, playerId: 0, snapshotInterval: 1 }), 'reliable');
    link.server.send(encodeServer({
      type: 'roundStart', round: 1, mapId: 'level1', modeId: 'ffa', endTick: 100, pointsToWin: 0, config: writeConfig(cfg), configHash: hashConfig(cfg) ^ 1,
    }), 'reliable');
    net.update(1);
    lobby.pump(1);
    expect(lobby.phase).toBe('closed');
    expect(lobby.closeReason).toMatch(/hash/);
  });
});

describe('rounds online', () => {
  const link = { latencyMs: 50, jitterMs: 20, loss: 0.05 };

  it('plays round after round on one connection, predicting cleanly in each', () => {
    const w = world(link, 2, 5, [], 6 * 60, 2 * 60);
    const [a, b] = w.clients;
    w.run(4000);
    const first = a!.session, id = a!.lobby.playerId;
    expect(first.round).toBe(1);
    expect(a!.lobby.result).toBeNull();
    expect(a!.lobby.timeLeft(0)).toBeGreaterThan(1500);
    expect(a!.lobby.timeLeft(0)).toBeLessThan(2500);

    w.run(2700); // into the intermission
    for (const c of [a!, b!]) {
      expect(c.lobby.result?.standings.map((s) => s.name).sort()).toEqual(['c0', 'c1']);
      const tick = c.session.view(0.5).tick;
      c.frame();
      expect(c.session.view(0.5).tick).toBe(tick); // the picture holds still
    }

    w.run(4000); // into round 2
    const second = a!.session;
    expect(second).not.toBe(first);
    expect(second.round).toBe(2);
    expect(a!.lobby.playerId).toBe(id);
    expect(a!.lobby.result).toBeNull();
    expect(second.view(1).players.size).toBe(2);
    // From the very first tick: the starting lead covers the round trip, and the known jitter.
    for (const r of [first, second]) expect(r.stats.mispredictions / r.stats.snapshots).toBeLessThan(0.02);
    expect(w.match.round!.sim.getPlayer(id)!.x).not.toBe(arena.def.spawns[id]!.x); // our inputs count again
  });

  it('shows names and running scores', () => {
    let n = 0;
    const shooter = (): InputFrame => ({ buttons: Button.Cast1, aim: (n++ >> 5) % 2 ? AIM_STEPS / 2 : 0, viewDelay: 0, pointX: 0, pointY: 0 });
    const w = world({ latencyMs: 40, jitterMs: 0, loss: 0 }, 2, 3, [shooter, () => NEUTRAL_INPUT]);
    w.run(1000);
    for (let i = 0; i < 14; i++) {
      // Back into the line of fire: every hit throws the target away from it.
      const [a, b] = w.match.round!.sim.state.players;
      Object.assign(b!, { x: a!.x + 60 * SUBPX, y: a!.y, vx: 0, vy: 0 });
      w.run(1000);
    }
    const { lobby, session } = w.clients[1]!;
    expect([...session.view(1).names.values()]).toEqual(['c0', 'c1']);
    const [first, second] = lobby.standings;
    expect(first).toMatchObject({ name: 'c0', deaths: 0 });
    expect(first!.kills).toBeGreaterThan(0);
    expect(first!.damage).toBeGreaterThanOrEqual(first!.kills * session.playerConfig.maxHp);
    expect(second!.deaths).toBe(first!.kills);
    expect(first!.kills).toBe(w.match.round!.sim.getPlayer(first!.playerId)!.kills);
  });

  it('someone joining between rounds sees the results, then plays the next round', () => {
    const w = world(link, 1, 9, [], 3 * 60, 3 * 60);
    w.run(4000);
    const conn = w.net.connect({ latencyMs: 20, jitterMs: 0, loss: 0 });
    w.server.connect(conn.server);
    const late = player(conn.client, 'late', () => NEUTRAL_INPUT, () => w.net.time);
    for (let i = 0; i < 20; i++) {
      w.run(16);
      late.frame();
    }
    expect(late.lobby.result?.standings.map((s) => s.name)).toEqual(['c0']);
    expect(late.lobby.timeLeft(w.net.time)).toBeLessThan(2500);
    expect(late.session.ready).toBe(true);
    for (let i = 0; i < 180; i++) {
      w.run(16);
      late.frame();
    }
    expect(late.lobby.result).toBeNull();
    expect(late.session.round).toBe(2);
  });

  it('says why it was turned away or cut off, but not when leaving by itself', () => {
    const reasons: string[] = [];
    const join = (ticket: string) => {
      const { server, lobby } = openServer();
      const net = new LoopbackNetwork();
      const l = net.connect();
      server.connect(l.server);
      const c = new LobbyClient({ connection: l.client, ticket, name: 'x', resolveMap: () => arena.def, onClosed: (r) => reasons.push(r) });
      for (let t = 1; t < 4; t++) net.update(t);
      return { c, net, lobby };
    };
    join('nope').c.pump(1);
    expect(reasons).toEqual(['that lobby no longer exists']);
    const cut = join(TEST_LOBBY_ID);
    cut.c.pump(1);
    cut.lobby.close('shutting down');
    cut.net.update(9);
    expect(reasons[1]).toBe('shutting down');
    const quit = join(TEST_LOBBY_ID);
    quit.c.dispose();
    quit.net.update(9);
    expect(reasons).toHaveLength(2);
    expect(quit.lobby.listing.players).toBe(0);
  });
});

describe('shrines online', () => {
  it('are shown as the server has them, with each opening and claim told once, and cost no mispredictions', () => {
    const { solids, spawns } = arena.def, everywhere = { x: -100_000 * SUBPX, y: -100_000 * SUBPX, w: 200_000 * SUBPX, h: 200_000 * SUBPX };
    const level = { ...arena, def: { solids, spawns, shrines: [everywhere] } };
    const mode = { ...shrineBattle({ roundTicks: 3600 }), config: { rules: { shrines: 1, shrineFirstTicks: 300, shrineNextTicks: 60, shrinePulseTicks: 30 } } };
    const net = new LoopbackNetwork(3), server = new GameServer();
    const match = server.openLobby(() => new MatchLobby({ id: 'm', name: 'M', mode, level, newBot: () => () => NEUTRAL_INPUT, rules: { roundPoints: [1], draftTicks: 10 } }));
    let now = 0, loop: GameLoop | null = null;
    // Allies: a hit by an enemy can't be predicted, with or without shrines.
    const clients = ['a', 'b'].map((name, i) => {
      const link = net.connect({ latencyMs: 40, jitterMs: 0, loss: 0 }), next = script(i);
      server.connect(link.server);
      let own: GameLoop | null = null;
      const lobby = new LobbyClient({
        connection: link.client, ticket: 'm', name, resolveMap: () => level.def,
        onRound: (session) => {
          own = new GameLoop(session, { sample: () => [next()] }, new FixedStepper(), () => now);
          if (i === 0) loop = own;
        },
      });
      return { lobby, frame: (): readonly SimEvent[] => (own ? own.frame(FRAME).events : (lobby.pump(now), [])) };
    });
    const told: SimEvent[] = [];
    const run = (ms: number): void => {
      const until = now + ms;
      let frames = Math.floor(now / FRAME);
      while (now < until) {
        net.update(++now);
        for (; frames < Math.floor(now / FRAME); frames++) {
          server.tick();
          clients.forEach((c, i) => {
            const events = c.frame().filter((e) => e.type.startsWith('shrine'));
            if (i === 0) told.push(...events);
          });
        }
      }
    };
    run(300);
    clients[1]!.lobby.command({ kind: 'side', side: 0 });
    clients[0]!.lobby.command({ kind: 'addBot', side: 1 });
    run(300);
    clients[0]!.lobby.command({ kind: 'start' });
    run(2500);
    expect(loop).not.toBeNull();
    const { session } = clients[0]!.lobby, before = session!.stats.mispredictions;
    expect(session!.view(1).shrine).toMatchObject({ progress: 0, state: { claims: 0 } });
    run(14_000);
    const truth = match.round!.sim.state.shrine!, shown = session!.view(1).shrine!;
    expect(truth.claims).toBeGreaterThan(0);
    expect(shown.state.claims).toBe(truth.claims);
    const claims = told.filter((e) => e.type === 'shrineClaim');
    expect(claims).toHaveLength(truth.claims);
    expect(told.filter((e) => e.type === 'shrineOpen').length).toBeGreaterThanOrEqual(truth.claims);
    expect(new Set(told.map((e) => `${e.type} ${e.tick}`)).size).toBe(told.length);
    expect(session!.stats.mispredictions).toBe(before);
  });
});

describe('a match with a room', () => {
  it('goes from the room into a round without mispredictions among allies, and back to the room', () => {
    const net = new LoopbackNetwork(1), server = new GameServer();
    const match = server.openLobby(() => new MatchLobby({
      id: 'm', name: 'M', mode: shrineBattle({ roundTicks: 600 }), level: arena, newBot: () => () => NEUTRAL_INPUT, intermissionTicks: 30, rules: { roundPoints: [1, 1], draftTicks: 120 },
    }));
    let now = 0;
    const waits: string[] = [];
    const clients = ['a', 'b'].map((name, i) => {
      const link = net.connect({ latencyMs: 40, jitterMs: 0, loss: 0 });
      server.connect(link.server);
      let loop: GameLoop | null = null;
      // Allies throwing fireballs through each other: the most there is to get wrong.
      const next = script(i);
      const lobby = new LobbyClient({
        connection: link.client, ticket: 'm', name, resolveMap: () => arena.def, onWaiting: (mapId) => waits.push(`${name} ${mapId}`),
        onRound: (session) => (loop = new GameLoop(session, { sample: () => [next()] }, new FixedStepper(), () => now)),
      });
      return { lobby, frame: () => (loop ? void loop.frame(FRAME) : lobby.pump(now)) };
    });
    const run = (ms: number): void => {
      const until = now + ms;
      let frames = Math.floor(now / FRAME);
      while (now < until) {
        net.update(++now);
        for (; frames < Math.floor(now / FRAME); frames++) {
          server.tick();
          for (const c of clients) c.frame();
        }
      }
    };
    const [a, b] = clients as [(typeof clients)[0], (typeof clients)[0]];
    run(300);
    expect(waits.sort()).toEqual(['a level1', 'b level1']);
    expect(a.lobby.room!.modeId).toBe('shrines');
    expect(a.lobby.session).toBeNull();
    b.lobby.command({ kind: 'side', side: 0 });
    a.lobby.command({ kind: 'addBot', side: 1 });
    run(300);
    expect(b.lobby.roster.map((p) => [p.name, p.side, p.bot])).toEqual([['a', 0, false], ['b', 0, false], ['Bot 1', 1, true]]);
    a.lobby.command({ kind: 'start' });
    run(300);
    expect(a.lobby).toMatchObject({ room: null, playing: false, match: { played: 0, roundPoints: [1, 1] }, draft: { waiting: [0, 1], offer: { picksLeft: 2 } } });
    // Run speed and mana that the client has to predict with too.
    const swift = server.lobby('m') as unknown as { match: { drafts: { builds: Map<number, number[]>; turns: Map<number, unknown> } } };
    swift.match.drafts.turns.clear();
    swift.match.drafts.builds.set(0, [UpgradeId.Swiftness, UpgradeId.Quickstep, UpgradeId.EpicBoots, UpgradeId.WizardsAmulet, UpgradeId.VampiricCloak]);
    run(6500);
    expect(a.lobby).toMatchObject({ playing: true, draft: null });
    expect(b.lobby.roster[0]!.upgrades).toHaveLength(5);
    expect(a.lobby.session!.view(1).statsOf(a.lobby.session!.view(1).players.get(0)!.state).maxRunSpeed).toBeGreaterThan(a.lobby.session!.playerConfig.maxRunSpeed);
    expect(a.lobby.session!.view(1).players.get(1)!.state.side).toBe(0);
    expect(match.round!.sim.state.players.slice(0, 2).every((p) => p.hp === 100 || p.lastHitBy > 1)).toBe(true);
    for (const c of clients) expect(c.lobby.session!.stats.mispredictions).toBeLessThanOrEqual(3); // while the clock settles
    run(5400);
    expect(a.lobby).toMatchObject({ playing: false, result: { next: 'draft', winner: null }, match: { played: 1, over: false } });
    run(800);
    expect(a.lobby).toMatchObject({ result: null, draft: { offer: { picksLeft: 2 } } });
    expect(waits).toHaveLength(6);
    run(2000 + 10000);
    expect(a.lobby).toMatchObject({ result: { next: 'room' }, match: { played: 2, over: true } });
    run(800);
    expect(a.lobby).toMatchObject({ result: null, match: null, draft: null, room: { hostId: 0 }, matchEnd: { roundPoints: [1, 1] } });
    expect(a.lobby.matchEnd!.rounds).toHaveLength(2);
    expect(a.lobby.matchEnd!.standings.map((s) => s.name).sort()).toEqual(['Bot 1', 'a', 'b']);
    a.lobby.command({ kind: 'start' });
    run(300);
    expect(a.lobby.matchEnd).toBeNull(); // the next match has started
    expect(waits).toHaveLength(10); // the room twice and three drafts, for each of the two
  });
});
