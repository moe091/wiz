import type { Channel, Connection } from './transport.js';

export interface LinkConditions {
  /** One-way base latency. */
  readonly latencyMs: number;
  /** Extra random delay in [0, jitterMs] per packet. Can reorder unreliable packets. */
  readonly jitterMs: number;
  /** Probability an unreliable packet is dropped (0..1). */
  readonly loss: number;
}

export const PERFECT_LINK: LinkConditions = { latencyMs: 0, jitterMs: 0, loss: 0 };

interface Packet {
  at: number;
  seq: number;
  to: LoopbackEnd;
  /** null = the sender closed the link. */
  data: Uint8Array | null;
  reason: string;
}

/**
 * In-memory network with simulated latency, jitter and loss. Time only moves
 * when update(now) is called and randomness is seeded, so tests are exactly
 * repeatable. The browser uses it too, to run a local server with bad-network
 * simulation without any real sockets.
 */
export class LoopbackNetwork {
  private now = 0;
  private seq = 0;
  private queue: Packet[] = [];
  private rng: number;

  constructor(seed = 1) {
    this.rng = seed | 0;
  }

  /**
   * Creates a linked pair. `up` applies to client->server, `down` to server->client.
   * Conditions can be changed later through the returned object.
   */
  connect(up: LinkConditions = PERFECT_LINK, down: LinkConditions = up): LoopbackLink {
    const client = new LoopbackEnd(this, up);
    const server = new LoopbackEnd(this, down);
    client.peer = server;
    server.peer = client;
    return { client, server, setConditions: (u, d = u) => ((client.conditions = u), (server.conditions = d)) };
  }

  /** Delivers everything due at or before `now`, in arrival order. */
  update(now: number): void {
    this.now = Math.max(this.now, now);
    if (this.queue.length === 0) return;
    this.queue.sort((a, b) => a.at - b.at || a.seq - b.seq);
    let i = 0;
    while (i < this.queue.length && this.queue[i]!.at <= this.now) i++;
    const due = this.queue.splice(0, i);
    for (const p of due) {
      if (p.data) p.to.deliver(p.data);
      else p.to.remoteClosed(p.reason);
    }
  }

  get time(): number {
    return this.now;
  }

  /** @internal */
  enqueue(to: LoopbackEnd, data: Uint8Array | null, at: number, reason = ''): void {
    this.queue.push({ at, seq: this.seq++, to, data, reason });
  }

  /** @internal mulberry32 */
  random(): number {
    this.rng = (this.rng + 0x6d2b79f5) | 0;
    let t = Math.imul(this.rng ^ (this.rng >>> 15), this.rng | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

export interface LoopbackLink {
  readonly client: Connection;
  readonly server: Connection;
  setConditions(up: LinkConditions, down?: LinkConditions): void;
}

class LoopbackEnd implements Connection {
  peer: LoopbackEnd | null = null;
  onMessage: ((data: Uint8Array) => void) | null = null;
  onClose: ((reason: string) => void) | null = null;
  bytesSent = 0;
  private closed = false;
  /** Reliable packets never overtake each other. */
  private lastReliableAt = 0;

  constructor(private readonly net: LoopbackNetwork, public conditions: LinkConditions) {}

  get open(): boolean {
    return !this.closed;
  }

  send(data: Uint8Array, channel: Channel): void {
    if (this.closed || !this.peer) return;
    this.bytesSent += data.length;
    const c = this.conditions;
    let at = this.net.time + c.latencyMs + this.net.random() * c.jitterMs;
    if (channel === 'reliable') {
      at = Math.max(at, this.lastReliableAt);
      this.lastReliableAt = at;
    } else if (this.net.random() < c.loss) {
      return;
    }
    this.net.enqueue(this.peer, data.slice(), at);
  }

  /** Closes now; the peer finds out after everything already sent reliably has arrived. */
  close(reason = 'closed'): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.(reason);
    if (this.peer) {
      const at = Math.max(this.net.time + this.conditions.latencyMs, this.lastReliableAt);
      this.net.enqueue(this.peer, null, at, reason);
    }
  }

  /** @internal */
  remoteClosed(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.(reason);
  }

  deliver(data: Uint8Array): void {
    if (!this.closed) this.onMessage?.(data);
  }
}
