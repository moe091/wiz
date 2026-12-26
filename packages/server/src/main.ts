import { WebSocketServer } from 'ws';
import { TICK_RATE } from '@wiz/sim';
import { MAX_MESSAGE_BYTES } from '@wiz/protocol';
import { DEFAULT_MAP_ID, getMap } from '@wiz/maps';
import { Match } from './Match.js';
import { wanderBot } from './bots.js';
import { WsConnection } from './node/WsConnection.js';

/**
 * Node host for one match over WebSocket.
 *   PORT=8787 MAP=level1 BOTS=1 SNAPSHOT_INTERVAL=1 npm run dev:server
 */
const env = (key: string, fallback: string): string => process.env[key] ?? fallback;
const port = Number(env('PORT', '8787'));
const map = getMap(env('MAP', DEFAULT_MAP_ID));
const bots = Number(env('BOTS', '0'));
const snapshotInterval = Number(env('SNAPSHOT_INTERVAL', '1'));

const match = new Match({ mapId: map.id, map: map.def, snapshotInterval });
for (let i = 0; i < bots; i++) match.addBot(wanderBot(i + 1));

const wss = new WebSocketServer({ port, maxPayload: MAX_MESSAGE_BYTES });
wss.on('connection', (ws, req) => {
  console.log(`[server] connection from ${req.socket.remoteAddress ?? '?'}`);
  match.connect(new WsConnection(ws));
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
    match.tick();
  }
}, 1);

setInterval(() => {
  const s = match.stats;
  const clients = match.clientStats().map((c) => `${c.name}#${c.id} slack ${c.slack} missed ${c.missed}`).join(', ');
  console.log(`[server] tick ${s.tick} players ${s.players} out ${(s.bytesOut / 1024).toFixed(0)} KB in ${(s.bytesIn / 1024).toFixed(0)} KB ${clients}`);
}, 5000).unref();

console.log(`[server] ${map.name} on ws://localhost:${port} (${TICK_RATE} Hz, snapshot every ${snapshotInterval} tick(s), ${bots} bot(s))`);
