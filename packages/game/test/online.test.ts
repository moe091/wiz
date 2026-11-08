import { describe, expect, it } from 'vitest';
import {
  AIM_STEPS, Button, NEUTRAL_INPUT, SUBPX, hashConfig, makeConfig, writeConfig, type InputFrame, type SimEvent,
} from '@wiz/sim';
import { ConditionedConnection, LoopbackNetwork, PROTOCOL_VERSION, encodeServer, type LinkConditions } from '@wiz/protocol';
import { getMap, playground } from '@wiz/maps';
import { Match } from '@wiz/server';
import { FixedStepper, GameLoop, OnlineSession } from '../src/core/index.js';

const FRAME = 1000 / 60;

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
    return { buttons, aim, viewDelay: 0 };
  };
}

interface Client {
  session: OnlineSession;
  loop: GameLoop;
  frozen: boolean;
  /** Every event the client delivered to presentation. */
  events: SimEvent[];
}

/** A match plus clients over a simulated network, all on one fake clock (1 ms resolution). */
function world(conditions: LinkConditions, clients = 1, seed = 1, scripts: (() => InputFrame)[] = []) {
  const net = new LoopbackNetwork(seed);
  const match = new Match({ mapId: playground.id, map: playground.def });
  let now = 0;
  const list: Client[] = [];
  for (let i = 0; i < clients; i++) {
    const link = net.connect(conditions);
    match.connect(link.server);
    const session = new OnlineSession({ connection: link.client, resolveMap: (id) => getMap(id).def, name: `c${i}` });
    const next = scripts[i] ?? script(i);
    const loop = new GameLoop(session, { sample: () => [next()] }, new FixedStepper(), () => now);
    list.push({ session, loop, frozen: false, events: [] });
  }
  let serverAcc = 0;
  const frameAcc = list.map((_, i) => i * 3); // clients render out of phase with each other and the server
  const run = (ms: number): void => {
    for (let i = 0; i < ms; i++) {
      now++;
      net.update(now);
      if ((serverAcc += 1) >= FRAME) {
        serverAcc -= FRAME;
        match.tick();
      }
      list.forEach((c, k) => {
        if ((frameAcc[k]! += 1) >= FRAME) {
          frameAcc[k]! -= FRAME;
          if (c.frozen) return;
          if (c.session.ready) c.events.push(...c.loop.frame(FRAME).events);
          else c.session.pump(now); // the app waits for ready before starting the loop
        }
      });
    }
  };
  return { net, match, clients: list, run };
}

describe('OnlineSession over a simulated network', () => {
  it('connects, predicts without mispredictions on a steady link, and settles its input slack', () => {
    const w = world({ latencyMs: 40, jitterMs: 0, loss: 0 });
    w.run(1000);
    const { session } = w.clients[0]!;
    expect(session.phase).toBe('playing');
    const before = session.stats.mispredictions;
    w.run(6000);
    expect(session.stats.mispredictions - before).toBe(0);
    expect(Math.abs(session.stats.slack - 2)).toBeLessThan(1.5);
    expect(session.stats.rttMs).toBeGreaterThan(70);
    expect(session.stats.rttMs).toBeLessThan(110);
    // The server really applied our inputs: the player moved.
    expect(w.match.sim.getPlayer(0)!.x).not.toBe(playground.def.spawns[0]!.x);
  });

  it('stays in sync through 10% loss and 30 ms jitter', () => {
    const w = world({ latencyMs: 50, jitterMs: 30, loss: 0.1 }, 1, 7);
    w.run(3000); // connect and let the clock settle
    const { session } = w.clients[0]!;
    const missed0 = w.match.clientStats()[0]!.missed, tick0 = w.match.currentTick;
    const mis0 = session.stats.mispredictions, snaps0 = session.stats.snapshots;
    w.run(10_000);
    expect(session.phase).toBe('playing');
    const missed = w.match.clientStats()[0]!.missed - missed0;
    expect(missed / (w.match.currentTick - tick0)).toBeLessThan(0.02); // redundancy + jitter margin absorb it
    expect((session.stats.mispredictions - mis0) / (session.stats.snapshots - snaps0)).toBeLessThan(0.03);
    expect(session.stats.targetSlack).toBeGreaterThan(2); // adapted to the jitter
  });

  it('draws remote players from snapshots, behind the server', () => {
    const w = world({ latencyMs: 30, jitterMs: 5, loss: 0 }, 2);
    w.run(3000);
    const [a] = w.clients;
    const view = a!.session.view(1);
    expect([...view.players.keys()].sort()).toEqual([0, 1]);
    const drawn = view.players.get(1)!;
    const server = w.match.sim.getPlayer(1)!;
    // Shown in the past: a few ticks behind, never ahead by more than rounding.
    expect(a!.session.stats.remoteDelay).toBeGreaterThan(1);
    expect(a!.session.stats.remoteDelay).toBeLessThan(6);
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
    expect(c.session.phase).toBe('playing');
    expect(c.session.stats.resyncs).toBeGreaterThanOrEqual(1);
    expect(c.session.stats.lead).toBeGreaterThan(0);
  });

  it('sends its view delay, so the server knows how far to rewind its hits', () => {
    const w = world({ latencyMs: 50, jitterMs: 0, loss: 0 });
    w.run(3000);
    const server = w.match.sim.getPlayer(0)!;
    const { stats } = w.clients[0]!.session;
    // Lead (~ one-way latency + slack) plus interpolation delay, in ticks.
    expect(server.viewDelay).toBeGreaterThan(4);
    expect(server.viewDelay).toBeLessThan(stats.lead + 8);
  });

  it('fights: hits land, damage and deaths are authoritative and delivered once', () => {
    // One player stands still; the other throws fireballs at it.
    let n = 0; // fires both ways, so it hits whichever side the victim spawned on
    const shooter = (): InputFrame => ({ buttons: Button.Cast1, aim: (n++ >> 5) % 2 ? AIM_STEPS / 2 : 0, viewDelay: 0 });
    const idle = (): InputFrame => NEUTRAL_INPUT;
    const w = world({ latencyMs: 40, jitterMs: 5, loss: 0 }, 2, 3, [shooter, idle]);
    w.run(15_000); // mana limits the fire rate: long enough for a kill
    const [a, b] = w.clients;
    // Ids follow the order the hellos arrived in, which jitter can swap.
    const shooterId = a!.session.localPlayerIds[0]!, victimId = b!.session.localPlayerIds[0]!;
    expect(w.match.sim.getPlayer(victimId)!.deaths).toBeGreaterThan(0);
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

  it('plays over a real link with simulated lag added on top (?server=…&rtt=…)', () => {
    const net = new LoopbackNetwork(); // the "real" link: instant, like a LAN
    const match = new Match({ mapId: playground.id, map: playground.def });
    const link = net.connect();
    match.connect(link.server);
    let now = 0;
    const conn = new ConditionedConnection(link.client, { up: { latencyMs: 60, jitterMs: 15, loss: 0.05 }, seed: 3 }, now);
    const session = new OnlineSession({ connection: conn, resolveMap: (id) => getMap(id).def });
    const next = script(0);
    const loop = new GameLoop(session, { sample: () => [next()] }, new FixedStepper(), () => now);
    let serverAcc = 0, frameAcc = 0, mis0 = 0, snaps0 = 0;
    for (let i = 0; i < 13_000; i++) {
      if (i === 3000) [mis0, snaps0] = [session.stats.mispredictions, session.stats.snapshots]; // after settling
      now++;
      conn.update(now);
      net.update(now);
      if ((serverAcc += 1) >= FRAME) {
        serverAcc -= FRAME;
        match.tick();
      }
      if ((frameAcc += 1) >= FRAME) {
        frameAcc -= FRAME;
        if (session.ready) loop.frame(FRAME);
        else session.pump(now);
      }
    }
    expect(session.phase).toBe('playing');
    expect(session.stats.rttMs).toBeGreaterThan(115); // 2 × 60 ms, plus jitter
    expect(session.stats.rttMs).toBeLessThan(160);
    expect((session.stats.mispredictions - mis0) / (session.stats.snapshots - snaps0)).toBeLessThan(0.03);
    expect(match.sim.getPlayer(0)!.x).not.toBe(playground.def.spawns[0]!.x);
  });

  it('refuses a server whose config does not match its hash', () => {
    const net = new LoopbackNetwork();
    const link = net.connect();
    const session = new OnlineSession({ connection: link.client, resolveMap: (id) => getMap(id).def });
    const cfg = makeConfig();
    link.server.send(encodeServer({
      type: 'welcome', protocol: PROTOCOL_VERSION, playerId: 0, mapId: 'playground', snapshotInterval: 1,
      config: writeConfig(cfg), configHash: hashConfig(cfg) ^ 1,
    }), 'reliable');
    net.update(1);
    session.pump(1);
    expect(session.phase).toBe('closed');
    expect(session.closeReason).toMatch(/hash/);
    session.tick([NEUTRAL_INPUT]); // harmless after close
  });
});
