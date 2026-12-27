/**
 * The main server's HTTP API, as JSON. Used by the menu (list, join) and by
 * game servers (heartbeat). See docs/ARCHITECTURE.md, section 2.
 *
 *   GET  /lobbies            -> LobbyListing[], without private ones
 *   POST /lobbies            -> CreateReply: a new private lobby; status 503 when no game server is there to run it
 *   POST /lobbies/:id/join   -> JoinReply, or an ApiError with status 404
 *   POST /servers/heartbeat  <- Heartbeat (needs the server key)
 */
export const MAIN_SERVER_PORT = 8786;
export const GAME_SERVER_PORT = 8787;
/** How often a game server reports in, and how long it may stay silent before its lobbies are delisted. */
export const HEARTBEAT_MS = 2000;
export const HEARTBEAT_TIMEOUT_MS = 7000;

export interface LobbyListing {
  readonly id: string;
  readonly name: string;
  readonly modeId: string;
  readonly mapId: string;
  readonly players: number;
  readonly maxPlayers: number;
  /** Only for those who have its id. */
  readonly private: boolean;
}

export interface JoinReply {
  /** WebSocket address of the game server running the lobby. */
  readonly url: string;
  /** Passed on in `hello`. Opaque to the client. */
  readonly ticket: string;
}

/** How to be the first to join. The lobby opens when its creator arrives. */
export interface CreateReply extends JoinReply {
  /** For others to join by. */
  readonly lobbyId: string;
}

export interface ApiError {
  readonly error: string;
}

export interface Heartbeat {
  /** Unique per game server process. */
  readonly serverId: string;
  /** Where players reach it, or null: same host as the main server, on `port` (development, LAN). */
  readonly url: string | null;
  readonly port: number;
  readonly lobbies: readonly LobbyListing[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const isCount = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;

function parseListing(v: unknown): LobbyListing | null {
  if (!isObject(v)) return null;
  const { id, name, modeId, mapId, players, maxPlayers } = v;
  if (!isText(id, 64) || !isText(name, 64) || !isText(modeId, 64) || !isText(mapId, 64)) return null;
  if (!isCount(players, 1000) || !isCount(maxPlayers, 1000) || typeof v.private !== 'boolean') return null;
  return { id, name, modeId, mapId, players, maxPlayers, private: v.private };
}

/** Checked copy of untrusted JSON, or null if it isn't a valid list of lobbies. */
export function parseLobbies(v: unknown): LobbyListing[] | null {
  if (!Array.isArray(v) || v.length > 1000) return null;
  const out = v.map(parseListing);
  return out.every((l) => l !== null) ? out : null;
}

/** Checked copy of untrusted JSON, or null if it isn't a valid heartbeat. */
export function parseHeartbeat(v: unknown): Heartbeat | null {
  if (!isObject(v)) return null;
  const { serverId, url, port } = v;
  const lobbies = parseLobbies(v.lobbies);
  if (!isText(serverId, 64) || !isCount(port, 65535) || !lobbies) return null;
  if (url !== null && !(isText(url, 200) && /^wss?:\/\//.test(url))) return null;
  return { serverId, url, port, lobbies };
}

/** Checked copy of untrusted JSON, or null if it isn't a valid join reply. */
export function parseJoinReply(v: unknown): JoinReply | null {
  if (!isObject(v) || !isText(v.url, 200) || !isText(v.ticket, 255)) return null;
  return { url: v.url, ticket: v.ticket };
}

/** Checked copy of untrusted JSON, or null if it isn't a valid answer to creating a lobby. */
export function parseCreateReply(v: unknown): CreateReply | null {
  const join = parseJoinReply(v);
  return join && isObject(v) && isText(v.lobbyId, 64) ? { ...join, lobbyId: v.lobbyId } : null;
}
