import { describe, expect, it } from 'vitest';
import { Button, NEUTRAL_INPUT, SUBPX, hashConfig, makeConfig, writeConfig, type InputFrame } from '@wiz/sim';
import { LoopbackNetwork, PROTOCOL_VERSION, encodeServer, type LinkConditions } from '@wiz/protocol';
import { getMap, playground } from '@wiz/maps';
import { Match } from '@wiz/server';
import { FixedStepper, GameLoop, OnlineSession } from '../src/core/index.js';

const FRAME = 1000 / 60;

/** Moves around: runs, jumps, dashes and levitates on a fixed schedule. */
function script(seed: number): () => InputFrame {
  let n = 0;
  return () => {
    const t = n++ + seed * 37;
    let buttons = (t >> 6) % 2 ? Button.Left : Button.Right;
    if (t % 50 < 12) buttons |= Button.Jump;
    if (t % 170 === 0) buttons |= Button.Dash;
    if (t % 300 > 240) buttons |= Button.Levitate;
    return { buttons, aim: 0 };
  };
}

interface Client {
  session: OnlineSession;
  loop: GameLoop;
  frozen: boolean;
}

/** A match plus clients over a simulated network, all on one fake clock (1 ms resolution). */
function world(conditions: LinkConditions, clients = 1, seed = 1) {
  const net = new LoopbackNetwork(seed);
  const match = new Match({ mapId: playground.id, map: playground.def });
  let now = 0;
  const list: Client[] = [];
  for (let i = 0; i < clients; i++) {
    const link = net.connect(conditions);
    match.connect(link.server);
    const session = new OnlineSession({ connection: link.client, resolveMap: (id) => getMap(id).def, name: `c${i}` });
    const next = script(i);
    const loop = new GameLoop(session, { sample: () => [next()] }, new FixedStepper(), () => now);
    list.push({ session, loop, frozen: false });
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
          if (c.session.ready) c.loop.frame(FRAME);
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
    expect(Math.abs(drawn.x - server.x / SUBPX)).toBeLessThan(60);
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
