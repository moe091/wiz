import type { Connection } from '@wiz/protocol';

/**
 * Connection over a browser WebSocket. Both channels are reliable and
 * ordered here (TCP); the protocol doesn't rely on that, so WebTransport
 * datagrams can replace the unreliable channel later without game changes.
 * Messages sent before the socket opens are queued.
 */
export class WebSocketConnection implements Connection {
  onMessage: ((data: Uint8Array) => void) | null = null;
  onClose: ((reason: string) => void) | null = null;
  private readonly ws: WebSocket;
  private readonly queue: Uint8Array<ArrayBuffer>[] = [];
  private closed = false;

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = () => {
      for (const d of this.queue.splice(0)) this.ws.send(d);
    };
    this.ws.onmessage = (e: MessageEvent) => {
      if (e.data instanceof ArrayBuffer) this.onMessage?.(new Uint8Array(e.data));
    };
    this.ws.onclose = (e: CloseEvent) => this.finish(e.reason || `socket closed (${e.code})`);
    this.ws.onerror = () => this.finish('connection failed');
  }

  get open(): boolean {
    return !this.closed;
  }

  /** Channel is ignored: WebSocket is always reliable and ordered. */
  send(data: Uint8Array): void {
    if (this.closed) return;
    const copy = data.slice(); // the socket may hold on to it; callers may reuse theirs
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(copy);
    else this.queue.push(copy);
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
