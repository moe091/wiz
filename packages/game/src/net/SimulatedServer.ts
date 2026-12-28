import { TICK_RATE } from '@wiz/sim';
import { LoopbackNetwork, TEST_LOBBY_ID, type Connection, type LinkConditions, type LoopbackLink } from '@wiz/protocol';
import { DropInLobby, GameServer, freeForAll, fighterBot, type BotDifficulty, type Level } from '@wiz/server';

export interface SimulatedServerOptions {
  readonly level: Level;
  readonly conditions: LinkConditions;
  readonly bots?: number;
  readonly botDifficulty?: BotDifficulty;
  /** Shorter than the real thing, to test what happens around the end of a round. */
  readonly roundSeconds?: number;
  readonly intermissionSeconds?: number;
}

/**
 * The real GameServer running inside this page, reached through an
 * in-memory network with simulated latency, jitter and loss. Same code
 * paths as online play, minus the sockets: the quickest way to feel and
 * debug netcode without starting a server.
 */
export class SimulatedServer {
  readonly server: GameServer;
  /** The latest connection, to make it worse while playing. */
  link: LoopbackLink | null = null;
  private readonly net = new LoopbackNetwork(Date.now() | 0);
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private acc = 0;

  constructor(private readonly opts: SimulatedServerOptions) {
    this.server = new GameServer({ onError: (e) => console.error('[simulated server]', e) });
    const lobby = this.server.openLobby(() => new DropInLobby({
      id: TEST_LOBBY_ID, name: 'Simulated Lobby', levels: [opts.level], seed: Date.now() | 0,
      mode: freeForAll((opts.roundSeconds ?? 300) * TICK_RATE), intermissionTicks: (opts.intermissionSeconds ?? 15) * TICK_RATE,
    }));
    for (let i = 0; i < (opts.bots ?? 0); i++) lobby.addBot(fighterBot(i + 1, opts.botDifficulty));
  }

  connect(): Connection {
    this.link = this.net.connect(this.opts.conditions);
    this.server.connect(this.link.server);
    return this.link.client;
  }

  /** Runs the server at 60 Hz and delivers packets, on a timer independent of rendering. */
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
        this.server.tick();
      }
      this.net.update(t);
    }, 2);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
