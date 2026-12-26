import type { WebSocket } from 'ws';
import type { Channel, Connection } from '@wiz/protocol';

/** Bytes waiting on a socket before unreliable messages are skipped, and before we give up on the client. */
const BACKED_UP = 256 * 1024;
const HOPELESS = 4 * 1024 * 1024;

/** Server end of a WebSocket as a Connection. Both channels are reliable over TCP. */
export class WsConnection implements Connection {
  onMessage: ((data: Uint8Array) => void) | null = null;
  onClose: ((reason: string) => void) | null = null;
  private closed = false;

  constructor(private readonly ws: WebSocket) {
    ws.on('message', (data, isBinary) => {
      if (!isBinary) return this.close('text frames not allowed');
      const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data);
      this.onMessage?.(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    });
    ws.on('close', (_code, reason) => this.finish(reason.toString() || 'disconnected'));
    ws.on('error', () => this.finish('socket error'));
  }

  get open(): boolean {
    return !this.closed;
  }

  send(data: Uint8Array, channel: Channel): void {
    if (this.closed) return;
    // Don't let a slow client grow our memory without bound. Snapshots can be skipped; a reliable message can't.
    const waiting = this.ws.bufferedAmount;
    if (channel === 'unreliable' && waiting > BACKED_UP) return;
    if (waiting > HOPELESS) return this.close('connection too slow');
    this.ws.send(data);
  }

  close(reason = 'closed'): void {
    if (this.closed) return;
    this.ws.close(1000, reason.slice(0, 120));
    this.finish(reason);
  }

  private finish(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.(reason);
  }
}
