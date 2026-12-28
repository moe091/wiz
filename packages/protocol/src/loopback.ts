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

/**
 * What TCP does when packets get lost: for a while nothing arrives, and then
 * everything sent since, in order and faster than it was sent, but not at once.
 */
export interface Stall {
  readonly ms: number;
  /** Packets delivered per ms once it is over, until the backlog is gone. Below what is sent, it never ends. */
  readonly drainPerMs: number;
  /** Default: both ways. */
  readonly direction?: 'up' | 'down' | 'both';
}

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
  /** Ends with a backlog, or waiting for a stall to be over. */
  private readonly stalled = new Set<LoopbackEnd>();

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
    return {
      client, server, setConditions: (u, d = u) => ((client.conditions = u), (server.conditions = d)),
      stall: (s) => {
        if (s.direction !== 'down') server.stall(this.now + s.ms, s.drainPerMs);
        if (s.direction !== 'up') client.stall(this.now + s.ms, s.drainPerMs);
      },
    };
  }

  /** Delivers everything due at or before `now`, in arrival order. */
  update(now: number): void {
    this.now = Math.max(this.now, now);
    for (const end of this.stalled) if (end.drain(this.now)) this.stalled.delete(end);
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

  /** @internal */
  hold(end: LoopbackEnd): void {
    this.stalled.add(end);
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
  /** Starts now. */
  stall(stall: Stall): void;
}

class LoopbackEnd implements Connection {
  peer: LoopbackEnd | null = null;
  onMessage: ((data: Uint8Array) => void) | null = null;
  onClose: ((reason: string) => void) | null = null;
  bytesSent = 0;
  private closed = false;
  /** Reliable packets never overtake each other. */
  private lastReliableAt = 0;
  /** While stalled: what has arrived but isn't let through yet (null: that the other end closed), from when on it is, and how fast. */
  private backlog: { data: Uint8Array | null; reason: string }[] | null = null;
  private openAt = 0;
  private drainPerMs = 0;
  private drained = 0;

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
  stall(until: number, drainPerMs: number): void {
    this.backlog ??= [];
    this.openAt = this.drained = until;
    this.drainPerMs = drainPerMs;
    this.net.hold(this);
  }

  /** @internal Lets through what is due. @returns whether the stall is over */
  drain(now: number): boolean {
    const { backlog } = this;
    if (!backlog) return true;
    if (now < this.openAt) return false;
    const n = Math.floor((now - this.drained) * this.drainPerMs);
    if (n < backlog.length) {
      this.drained += n / this.drainPerMs;
      for (const m of backlog.splice(0, n)) this.pass(m.data, m.reason);
      return false;
    }
    this.backlog = null;
    for (const m of backlog) this.pass(m.data, m.reason);
    return true;
  }

  private pass(data: Uint8Array | null, reason: string): void {
    if (this.closed) return;
    if (data) return this.onMessage?.(data);
    this.closed = true;
    this.onClose?.(reason);
  }

  /** @internal */
  remoteClosed(reason: string): void {
    if (this.closed) return;
    if (this.backlog) this.backlog.push({ data: null, reason });
    else this.pass(null, reason);
  }

  deliver(data: Uint8Array): void {
    if (this.closed) return;
    if (this.backlog) this.backlog.push({ data, reason: '' });
    else this.pass(data, '');
  }
}
