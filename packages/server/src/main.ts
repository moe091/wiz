import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { TICK_RATE } from '@wiz/sim';
import { GAME_SERVER_PORT, MAIN_SERVER_PORT, MAX_MESSAGE_BYTES, TEST_LOBBY_ID } from '@wiz/protocol';
import { DEFAULT_MAP_ID, MAPS, getMap } from '@wiz/maps';
import { DEFAULT_BOT_DIFFICULTY, fighterBot, isBotDifficulty } from './bots.js';
import { freeForAll } from './GameMode.js';
import { GameServer } from './GameServer.js';
import { WsConnection } from './node/WsConnection.js';
import { startHeartbeat } from './node/heartbeat.js';

/**
 * Node host for a game server over WebSocket. Settings (environment):
 *   PORT               8787
 *   MAIN_URL           main server to report to (http://localhost:8786); "off" to run alone
 *   PUBLIC_URL         ws(s):// address players reach us at; unset: the main server's own host
 *   SERVER_KEY         shared with the main server
 *   MAP                level to play, or all: every level in turn (sanctum)
 *   MIN_PLAYERS        bots fill the test lobby up to this many while anybody plays (8); 0: never
 *   BOTS               bots that are always in the test lobby (0)
 *   BOT_DIFFICULTY     easy, medium or hard (medium)
 *   ROUND_SECONDS, INTERMISSION_SECONDS   300, 15
 *   SNAPSHOT_INTERVAL  ticks between snapshots (1)
 */
const env = (key: string, fallback: string): string => process.env[key] ?? fallback;
const port = Number(env('PORT', String(GAME_SERVER_PORT)));
const mainUrl = env('MAIN_URL', `http://localhost:${MAIN_SERVER_PORT}`);
const publicUrl = process.env.PUBLIC_URL ?? null;
const mapId = env('MAP', DEFAULT_MAP_ID), levels = mapId === 'all' ? MAPS : [getMap(mapId)];
const bots = Number(env('BOTS', '0')), minPlayers = Number(env('MIN_PLAYERS', '8'));
const difficulty = env('BOT_DIFFICULTY', DEFAULT_BOT_DIFFICULTY);
if (!isBotDifficulty(difficulty)) throw new Error(`BOT_DIFFICULTY can't be "${difficulty}": use easy, medium or hard`);
let botSeed = 0;
const newBot = () => fighterBot(++botSeed, difficulty);
const snapshotInterval = Number(env('SNAPSHOT_INTERVAL', '1'));

const server = new GameServer({
  onError: (e, lobbyId) => console.error(`[server] ${lobbyId ? `lobby "${lobbyId}" failed and was restarted` : 'error in a client message'}:`, e),
  onLobby: (lobby) => {
    if (lobby.id === TEST_LOBBY_ID) for (let i = 0; i < bots; i++) lobby.addBot(newBot());
  },
});
server.openLobby({
  id: TEST_LOBBY_ID, name: 'Test Lobby', levels, snapshotInterval, seed: Date.now() | 0, fill: { players: minPlayers, bot: newBot },
  mode: freeForAll(Number(env('ROUND_SECONDS', '300')) * TICK_RATE),
  intermissionTicks: Number(env('INTERMISSION_SECONDS', '15')) * TICK_RATE,
});

const wss = new WebSocketServer({ port, maxPayload: MAX_MESSAGE_BYTES });
wss.on('connection', (ws, req) => {
  console.log(`[server] connection from ${req.socket.remoteAddress ?? '?'}`);
  server.connect(new WsConnection(ws));
});

// Fixed 60 Hz loop. Timers are coarse, so catch up from the measured time (up to 5 ticks).
const tickMs = 1000 / TICK_RATE;
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc += Math.min(now - last, tickMs * 5);
  last = now;
  while (acc >= tickMs) {
    acc -= tickMs;
    server.tick();
  }
}, 1);

// Traffic and players, while there are any.
setInterval(() => {
  const s = server.stats;
  for (const { id } of server.listings()) {
    const lobby = server.lobby(id);
    const clients = lobby?.clientStats() ?? [];
    if (!lobby || clients.length === 0) continue;
    const who = clients.map((c) => `${c.name}#${c.id} slack ${c.slack} missed ${c.missed}`).join(', ');
    console.log(`[server] ${id} round ${lobby.round.number} tick ${lobby.round.sim.tick} out ${(s.bytesOut / 1024).toFixed(0)} KB in ${(s.bytesIn / 1024).toFixed(0)} KB ${who}`);
  }
}, 5000).unref();

if (mainUrl !== 'off') {
  const serverId = randomUUID();
  startHeartbeat(mainUrl, env('SERVER_KEY', 'dev'), () => ({ serverId, url: publicUrl, port, lobbies: server.listings() }));
}
console.log(`[server] game server on ws://localhost:${port} (${TICK_RATE} Hz, snapshot every ${snapshotInterval} tick(s), ${difficulty} bots: ${bots} always, more up to ${minPlayers} players)`);
