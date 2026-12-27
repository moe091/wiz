import { PROTOCOL_VERSION, type Connection, type LobbyListing } from '@wiz/protocol';
import { ClientLink, newTrafficStats, type TrafficStats } from './ClientLink.js';
import type { Lobby } from './Lobby.js';

/** Makes a lobby. Called again if it fails and has to start over. */
export type LobbyFactory = () => Lobby;

export interface GameServerOptions {
  /** Told about failures that were contained. */
  readonly onError?: (e: unknown, lobbyId: string | null) => void;
  /**
   * Lets a ticket for a lobby that isn't running open it: its id and how to
   * make it, or null if the ticket doesn't entitle to that.
   */
  readonly openByTicket?: (ticket: string) => { readonly id: string; readonly create: LobbyFactory } | null;
  /** Tickets open no more once this many lobbies are running. */
  readonly maxLobbies?: number;
}

/** Ticks a connection may stay silent before it must have said hello. */
const HELLO_TICKS = 10 * 60;

/**
 * Runs any number of lobbies in one process and sends each new connection to
 * the lobby its ticket is for. A lobby that fails takes only its own players
 * with it, and is opened again.
 *
 * Runtime-agnostic, like Lobby: a host (Node, the page's simulated server, a
 * test) hands it Connections and calls tick() at 60 Hz.
 */
export class GameServer {
  readonly stats: TrafficStats = newTrafficStats();
  private readonly lobbies = new Map<string, { create: LobbyFactory; lobby: Lobby }>();
  /** Connections that haven't said hello yet, and how long they have left. */
  private readonly waiting = new Map<ClientLink, number>();

  constructor(private readonly options: GameServerOptions = {}) {}

  openLobby<T extends Lobby>(create: () => T): T {
    const lobby = create();
    if (this.lobbies.has(lobby.id)) throw new Error(`lobby "${lobby.id}" already exists`);
    this.lobbies.set(lobby.id, { create, lobby });
    return lobby;
  }

  closeLobby(id: string, reason: string): void {
    const entry = this.lobbies.get(id);
    this.lobbies.delete(id);
    entry?.lobby.close(reason);
  }

  lobby(id: string): Lobby | undefined {
    return this.lobbies.get(id)?.lobby;
  }

  listings(): LobbyListing[] {
    return [...this.lobbies.values()].map(({ lobby }) => lobby.listing);
  }

  /** Takes ownership of a new connection. It joins a lobby once it says hello. */
  connect(conn: Connection): void {
    const link = new ClientLink(conn, this.stats, (e) => this.options.onError?.(e, null));
    this.waiting.set(link, HELLO_TICKS);
    link.onClose = () => this.waiting.delete(link);
    link.onMessage = (m) => {
      if (m.type !== 'hello') return;
      this.waiting.delete(link);
      if (m.protocol !== PROTOCOL_VERSION) return link.reject(`game version ${m.protocol} does not match the server's (${PROTOCOL_VERSION})`);
      const lobby = this.lobbyFor(m.ticket);
      if (typeof lobby === 'string') return link.reject(lobby);
      lobby.join(link, m.name);
    };
  }

  tick(): void {
    for (const [link, left] of this.waiting) {
      link.tick();
      if (left > 0) this.waiting.set(link, left - 1);
      else link.close('no hello');
    }
    for (const [id, { create, lobby }] of [...this.lobbies]) {
      try {
        lobby.tick();
        if (lobby.expired) this.closeLobby(id, 'everybody left');
      } catch (e) {
        this.options.onError?.(e, id);
        this.closeLobby(id, 'the lobby crashed');
        this.openLobby(create);
      }
    }
  }

  /**
   * The lobby a ticket is for, or why there is none. For one that is running
   * the ticket is just its id for now; see docs/ARCHITECTURE.md.
   */
  private lobbyFor(ticket: string): Lobby | string {
    const running = this.lobby(ticket);
    if (running) return running;
    const order = this.options.openByTicket?.(ticket);
    if (!order) return 'that lobby no longer exists';
    const { maxLobbies = Infinity } = this.options;
    return this.lobby(order.id) ?? (this.lobbies.size < maxLobbies ? this.openLobby(order.create) : 'this server is full');
  }
}
