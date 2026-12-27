import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { parseHeartbeat, type ApiError, type CreateReply, type JoinReply, type LobbyListing } from '@wiz/protocol';
import { signOpenTicket } from '@wiz/protocol/tickets';
import type { LobbyDirectory } from './LobbyDirectory.js';

const MAX_BODY_BYTES = 256 * 1024;

type Body = LobbyListing[] | JoinReply | CreateReply | ApiError | { ok: true };

/** The API in protocol/src/mainServerApi.ts over HTTP. */
export function createMainServer(directory: LobbyDirectory, serverKey: string): Server {
  return createServer((req, res) => {
    handle(req, directory, serverKey).then(
      ([status, body]) => reply(res, status, body),
      (e: unknown) => {
        console.error('[main]', e);
        reply(res, 500, { error: 'server error' });
      },
    );
  });
}

async function handle(req: IncomingMessage, directory: LobbyDirectory, serverKey: string): Promise<[number, Body]> {
  const path = (req.url ?? '/').split('?')[0]!;
  if (req.method === 'GET' && path === '/lobbies') return [200, directory.list()];

  if (req.method === 'POST' && path === '/lobbies') {
    const id = newLobbyId(), url = directory.reserve(id, hostName(req));
    return url ? [200, { lobbyId: id, url, ticket: signOpenTicket(serverKey, id) }] : [503, { error: 'No game server is running right now.' }];
  }

  const lobbyId = /^\/lobbies\/([\w-]{1,64})\/join$/.exec(path)?.[1];
  if (req.method === 'POST' && lobbyId) {
    const found = directory.join(lobbyId, hostName(req));
    return found ? [200, found] : [404, { error: 'That lobby is not running.' }];
  }

  if (req.method === 'POST' && path === '/servers/heartbeat') {
    if (!sameKey(req.headers.authorization ?? '', `Bearer ${serverKey}`)) return [401, { error: 'wrong server key' }];
    const beat = parseHeartbeat(await readJson(req));
    if (!beat) return [400, { error: 'malformed heartbeat' }];
    directory.heartbeat(beat);
    return [200, { ok: true }];
  }
  return [404, { error: 'not found' }];
}

/** Short enough for a link, and nothing anyone could guess: it is all that keeps strangers out. */
const newLobbyId = (): string => randomBytes(8).toString('base64url');

function reply(res: ServerResponse, status: number, body: Body): void {
  // Any page may call this: it holds no cookies or logins to abuse.
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** The host part of the address the caller used for us. */
function hostName(req: IncomingMessage): string {
  try {
    return new URL(`http://${req.headers.host ?? ''}`).hostname;
  } catch {
    return 'localhost';
  }
}

/** Compares without giving away, through timing, how much was right. */
function sameKey(a: string, b: string): boolean {
  const digest = (s: string): Buffer => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
}

/** The body as JSON, or null if it is too big or isn't JSON. */
async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    if ((size += chunk.length) > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    return null;
  }
}
