import { TICK_RATE, type MapDef } from '@wiz/sim';
import { LoopbackNetwork, type Connection, type LinkConditions } from '@wiz/protocol';
import { Match, wanderBot } from '@wiz/server';

export interface SimulatedServerOptions {
  readonly mapId: string;
  readonly map: MapDef;
  readonly conditions: LinkConditions;
  readonly bots?: number;
}

/**
 * The real server Match running inside this page, reached through an
 * in-memory network with simulated latency, jitter and loss. Same code
 * paths as online play, minus the sockets: the quickest way to feel and
 * debug netcode without starting a server.
 */
export class SimulatedServer {
  readonly match: Match;
  private readonly net = new LoopbackNetwork(Date.now() | 0);
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private acc = 0;

  constructor(private readonly opts: SimulatedServerOptions) {
    this.match = new Match({ mapId: opts.mapId, map: opts.map });
    for (let i = 0; i < (opts.bots ?? 0); i++) this.match.addBot(wanderBot(i + 1));
  }

  connect(): Connection {
    const link = this.net.connect(this.opts.conditions);
    this.match.connect(link.server);
    return link.client;
  }

  /** Runs the match at 60 Hz and delivers packets, on a timer independent of rendering. */
  start(now: () => number = () => performance.now()): void {
    if (this.timer) return;
    this.last = now();
    const tickMs = 1000 / TICK_RATE;
    this.timer = setInterval(() => {
      const t = now();
      this.acc += Math.min(t - this.last, 250);
      this.last = t;
      this.net.update(t);
      while (this.acc >= tickMs) {
        this.acc -= tickMs;
        this.match.tick();
      }
      this.net.update(t);
    }, 2);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
