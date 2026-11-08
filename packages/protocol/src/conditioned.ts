import { LoopbackNetwork, type LinkConditions, type LoopbackLink } from './loopback.js';
import { channelOf } from './messages.js';
import type { Channel, Connection } from './transport.js';

export interface ConditionedOptions {
  /** Client -> server. */
  readonly up: LinkConditions;
  /** Server -> client. Defaults to `up`. */
  readonly down?: LinkConditions;
  readonly seed?: number;
}

/**
 * Wraps a real client connection and adds simulated latency, jitter and loss
 * on top of whatever the real link has, in both directions. For feeling a
 * bad connection against a real server (on a LAN, where the real link is
 * near perfect).
 *
 * Timer-free like LoopbackNetwork: nothing moves until update(now) is called,
 * so the owner drives it (a short interval in the browser, a fake clock in
 * tests). Loss only applies to messages the protocol sends unreliably.
 */
export class ConditionedConnection implements Connection {
  private readonly net: LoopbackNetwork;
  private readonly link: LoopbackLink;

  constructor(inner: Connection, opts: ConditionedOptions, now = 0) {
    this.net = new LoopbackNetwork(opts.seed ?? 1);
    this.net.update(now);
    this.link = this.net.connect(opts.up, opts.down ?? opts.up);
    const far = this.link.server; // stands in for the real server: forwards to and from `inner`
    far.onMessage = (d) => inner.send(d, channelOf(d));
    far.onClose = (reason) => inner.close(reason);
    inner.onMessage = (d) => far.send(d, channelOf(d));
    inner.onClose = (reason) => far.close(reason);
  }

  /** Delivers everything due by `now` (ms). */
  update(now: number): void {
    this.net.update(now);
  }

  /** Changes the simulated conditions from now on. */
  setConditions(up: LinkConditions, down: LinkConditions = up): void {
    this.link.setConditions(up, down);
  }

  get open(): boolean {
    return this.link.client.open;
  }

  get onMessage(): ((data: Uint8Array) => void) | null {
    return this.link.client.onMessage;
  }

  set onMessage(f: ((data: Uint8Array) => void) | null) {
    this.link.client.onMessage = f;
  }

  get onClose(): ((reason: string) => void) | null {
    return this.link.client.onClose;
  }

  set onClose(f: ((reason: string) => void) | null) {
    this.link.client.onClose = f;
  }

  send(data: Uint8Array, channel: Channel): void {
    this.link.client.send(data, channel);
  }

  close(reason?: string): void {
    this.link.client.close(reason);
  }
}
