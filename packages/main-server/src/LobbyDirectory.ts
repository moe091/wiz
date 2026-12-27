import { HEARTBEAT_TIMEOUT_MS, type Heartbeat, type JoinReply, type LobbyListing } from '@wiz/protocol';

/** By then the first player has long arrived and the server has reported the lobby, or nobody came. */
const RESERVED_MS = 60_000;

const addressOf = (server: Heartbeat, ownHost: string): string => server.url ?? `ws://${ownHost}:${server.port}`;

/**
 * Every lobby on every game server, from their heartbeats. In memory only:
 * it changes constantly, and fills up again by itself after a restart.
 */
export class LobbyDirectory {
  /** Lobbies we sent someone to open, until their server reports them. */
  private readonly reserved = new Map<string, { serverId: string; until: number }>();
  private readonly servers = new Map<string, { beat: Heartbeat; at: number }>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  heartbeat(beat: Heartbeat): void {
    // A restarted server has a new id but the same address: replace it at once rather than list both.
    for (const [id, { beat: b }] of this.servers) if (b.url === beat.url && b.port === beat.port) this.servers.delete(id);
    this.servers.set(beat.serverId, { beat, at: this.now() });
  }

  /** Those open to everybody. */
  list(): LobbyListing[] {
    return this.live().flatMap((b) => b.lobbies).filter((l) => !l.private);
  }

  /**
   * Where to play a lobby, or null if it doesn't exist.
   * @param ownHost the host name the player reached us at, for game servers that didn't say where they are
   */
  join(lobbyId: string, ownHost: string): JoinReply | null {
    const live = this.live(), reserved = this.reserved.get(lobbyId)?.serverId;
    const server = live.find((b) => b.lobbies.some((l) => l.id === lobbyId)) ?? live.find((b) => b.serverId === reserved);
    if (!server) return null;
    // The game server has the last word on whether there is room.
    return { url: addressOf(server, ownHost), ticket: lobbyId };
  }

  /** Picks the game server with the fewest lobbies for a new one, and returns its address. Null if there is none. */
  reserve(lobbyId: string, ownHost: string): string | null {
    const server = this.live().sort((a, b) => a.lobbies.length - b.lobbies.length)[0];
    if (!server) return null;
    const now = this.now();
    for (const [id, { until }] of this.reserved) if (until < now) this.reserved.delete(id);
    this.reserved.set(lobbyId, { serverId: server.serverId, until: now + RESERVED_MS });
    return addressOf(server, ownHost);
  }

  private live(): Heartbeat[] {
    const oldest = this.now() - HEARTBEAT_TIMEOUT_MS;
    for (const [id, { at }] of this.servers) if (at < oldest) this.servers.delete(id);
    return [...this.servers.values()].map((s) => s.beat);
  }
}
