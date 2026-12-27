import { MAIN_SERVER_PORT, parseCreateReply, parseJoinReply, parseLobbies, type CreateReply, type JoinReply, type LobbyListing } from '@wiz/protocol';

const TIMEOUT_MS = 5000;

/** The menu's line to the main server. Failures are Errors with a message fit to show. */
export class MainServerClient {
  constructor(private readonly baseUrl: string) {}

  async lobbies(): Promise<LobbyListing[]> {
    const list = parseLobbies(await this.request('/lobbies'));
    if (!list) throw new Error('The server sent an unexpected answer.');
    return list;
  }

  /** Where to connect, and the ticket to show there. */
  async join(lobbyId: string): Promise<JoinReply> {
    const reply = parseJoinReply(await this.request(`/lobbies/${encodeURIComponent(lobbyId)}/join`, 'POST'));
    if (!reply) throw new Error('The server sent an unexpected answer.');
    return reply;
  }

  /** Opens a private lobby, for us to be the first in. */
  async create(): Promise<CreateReply> {
    const reply = parseCreateReply(await this.request('/lobbies', 'POST'));
    if (!reply) throw new Error('The server sent an unexpected answer.');
    return reply;
  }

  private async request(path: string, method = 'GET'): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(this.baseUrl + path, { method, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Error("Can't reach the main server. Is it running?");
    }
    const body: unknown = await res.json().catch(() => null);
    if (res.ok) return body;
    const error = typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
    throw new Error(typeof error === 'string' ? error : `The main server answered ${res.status}.`);
  }
}

/** Set VITE_MAIN_URL when building for real; in development it is the host that served the page. */
export function mainServerUrl(): string {
  const configured = (import.meta.env as Record<string, unknown>).VITE_MAIN_URL;
  return typeof configured === 'string' && configured ? configured : `http://${location.hostname}:${MAIN_SERVER_PORT}`;
}
