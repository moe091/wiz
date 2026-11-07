/**
 * - reliable: delivered once, in order (handshake, rare control messages).
 * - unreliable: may be lost, duplicated or reordered (inputs, snapshots).
 * WebSocket delivers both reliably; WebTransport will map unreliable to datagrams.
 */
export type Channel = 'reliable' | 'unreliable';

/**
 * One end of a client/server link. The same shape on both sides and for
 * every transport (WebSocket, WebTransport, in-memory loopback), so game
 * code never knows which one it runs over.
 */
export interface Connection {
  readonly open: boolean;
  send(data: Uint8Array, channel: Channel): void;
  close(reason?: string): void;
  /** Set by the owner. Called for each received message. */
  onMessage: ((data: Uint8Array) => void) | null;
  /** Called once when the link closes, from either side. */
  onClose: ((reason: string) => void) | null;
}

/** Accepts connections (server side). */
export interface ConnectionListener {
  onConnection: ((c: Connection) => void) | null;
}
