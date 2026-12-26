import { PROTOCOL_VERSION, type Connection, type LobbyListing } from '@wiz/protocol';
import { ClientLink, newTrafficStats, type TrafficStats } from './ClientLink.js';
import { Lobby, type LobbySettings } from './Lobby.js';

export interface GameServerOptions {
  /** Told about failures that were contained. */
  readonly onError?: (e: unknown, lobbyId: string | null) => void;
  /** Called for each lobby opened, also when a failed one is opened again (to add bots, say). */
  readonly onLobby?: (lobby: Lobby) => void;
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
  private readonly lobbies = new Map<string, { settings: LobbySettings; lobby: Lobby }>();
  /** Connections that haven't said hello yet, and how long they have left. */
  private readonly waiting = new Map<ClientLink, number>();

  constructor(private readonly options: GameServerOptions = {}) {}

  openLobby(settings: LobbySettings): Lobby {
    if (this.lobbies.has(settings.id)) throw new Error(`lobby "${settings.id}" already exists`);
    const lobby = new Lobby(settings);
    this.lobbies.set(settings.id, { settings, lobby });
    this.options.onLobby?.(lobby);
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
      // For now a ticket is just the lobby's id; see docs/ARCHITECTURE.md.
      const lobby = this.lobby(m.ticket);
      if (!lobby) return link.reject('that lobby no longer exists');
      lobby.join(link, m.name);
    };
  }

  tick(): void {
    for (const [link, left] of this.waiting) {
      link.tick();
      if (left > 0) this.waiting.set(link, left - 1);
      else link.close('no hello');
    }
    for (const [id, { settings, lobby }] of [...this.lobbies]) {
      try {
        lobby.tick();
      } catch (e) {
        this.options.onError?.(e, id);
        this.closeLobby(id, 'the lobby crashed');
        this.openLobby(settings);
      }
    }
  }
}
