import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Tickets with which a game server opens a lobby that doesn't exist yet. The
 * main server signs them with the key both share, so it never has to reach a
 * game server: the first player to arrive brings the order along.
 *
 *   <lobby id>.<expiry, base 36 ms>.<signature>
 */
const LIFETIME_MS = 60_000;

const signature = (key: string, body: string): Buffer => createHmac('sha256', key).update(body).digest();

export function signOpenTicket(key: string, lobbyId: string, now = Date.now()): string {
  if (!/^[\w-]{1,64}$/.test(lobbyId)) throw new RangeError(`bad lobby id "${lobbyId}"`);
  const body = `${lobbyId}.${(now + LIFETIME_MS).toString(36)}`;
  return `${body}.${signature(key, body).toString('base64url')}`;
}

/** The lobby to open, or null if the ticket is not one of ours, or too old. */
export function readOpenTicket(key: string, ticket: string, now = Date.now()): string | null {
  const [, body, lobbyId, expires, mac] = /^(([\w-]{1,64})\.([0-9a-z]{1,12}))\.([\w-]{43})$/.exec(ticket) ?? [];
  if (!body || !lobbyId || !expires || !mac) return null;
  const given = Buffer.from(mac, 'base64url'), right = signature(key, body);
  if (given.length !== right.length || !timingSafeEqual(given, right)) return null;
  return parseInt(expires, 36) >= now ? lobbyId : null;
}
