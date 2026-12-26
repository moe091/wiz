import { HEARTBEAT_TIMEOUT_MS, type Heartbeat, type JoinReply, type LobbyListing } from '@wiz/protocol';

/**
 * Every lobby on every game server, from their heartbeats. In memory only:
 * it changes constantly, and fills up again by itself after a restart.
 */
export class LobbyDirectory {
  private readonly servers = new Map<string, { beat: Heartbeat; at: number }>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  heartbeat(beat: Heartbeat): void {
    // A restarted server has a new id but the same address: replace it at once rather than list both.
    for (const [id, { beat: b }] of this.servers) if (b.url === beat.url && b.port === beat.port) this.servers.delete(id);
    this.servers.set(beat.serverId, { beat, at: this.now() });
  }

  list(): LobbyListing[] {
    return this.live().flatMap((b) => b.lobbies);
  }

  /**
   * Where to play a lobby, or null if it doesn't exist.
   * @param ownHost the host name the player reached us at, for game servers that didn't say where they are
   */
  join(lobbyId: string, ownHost: string): JoinReply | null {
    const server = this.live().find((b) => b.lobbies.some((l) => l.id === lobbyId));
    if (!server) return null;
    // The game server has the last word on whether there is room.
    return { url: server.url ?? `ws://${ownHost}:${server.port}`, ticket: lobbyId };
  }

  private live(): Heartbeat[] {
    const oldest = this.now() - HEARTBEAT_TIMEOUT_MS;
    for (const [id, { at }] of this.servers) if (at < oldest) this.servers.delete(id);
    return [...this.servers.values()].map((s) => s.beat);
  }
}
