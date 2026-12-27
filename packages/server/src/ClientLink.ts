import { ProtocolError, decodeClient, encodeServer, type Channel, type ClientMessage, type Connection, type ServerMessage } from '@wiz/protocol';

export interface TrafficStats {
  bytesOut: number;
  bytesIn: number;
  droppedMessages: number;
  protocolErrors: number;
}

export const newTrafficStats = (): TrafficStats => ({ bytesOut: 0, bytesIn: 0, droppedMessages: 0, protocolErrors: 0 });

const MAX_PROTOCOL_ERRORS = 10;

/**
 * One client's connection as decoded messages. Nothing a client sends gets
 * past here unchecked: malformed messages are dropped (and too many end the
 * connection), floods are cut off, and a failure while handling one client's
 * message costs only that client.
 */
export class ClientLink {
  /** Set by whoever is responsible for the client: the game server until it says hello, then its lobby. */
  onMessage: ((m: ClientMessage) => void) | null = null;
  onClose: (() => void) | null = null;
  /** Token bucket. */
  private tokens: number;
  private errors = 0;
  /** Ticks since anything arrived. A client pings every second, even in a hidden tab. */
  silence = 0;

  constructor(
    private readonly conn: Connection,
    private readonly stats: TrafficStats,
    private readonly onError: (e: unknown) => void,
    /** Messages per second before dropping. */
    private readonly rate = 240,
  ) {
    this.tokens = rate;
    conn.onMessage = (data) => this.receive(data);
    conn.onClose = () => this.onClose?.();
  }

  /** Call 60 times a second. */
  tick(): void {
    this.silence++;
    this.tokens = Math.min(this.rate, this.tokens + this.rate / 60);
  }

  send(m: ServerMessage, channel: Channel): void {
    if (!this.conn.open) return;
    const bytes = encodeServer(m);
    this.stats.bytesOut += bytes.length;
    this.conn.send(bytes, channel);
  }

  reject(reason: string): void {
    this.send({ type: 'reject', reason }, 'reliable');
    this.close(reason);
  }

  close(reason: string): void {
    this.conn.close(reason);
  }

  private receive(data: Uint8Array): void {
    this.stats.bytesIn += data.length;
    this.silence = 0;
    if (this.tokens < 1) {
      this.stats.droppedMessages++;
      return;
    }
    this.tokens--;
    try {
      this.onMessage?.(decodeClient(data));
    } catch (e) {
      if (e instanceof ProtocolError) {
        this.stats.protocolErrors++;
        if (++this.errors > MAX_PROTOCOL_ERRORS) this.close('protocol errors');
        return;
      }
      this.onError(e);
      this.close('server error');
    }
  }
}
