import Phaser from 'phaser';
import { getMap, type MapEntry } from '@wiz/maps';
import type { Connection } from '@wiz/protocol';
import { GameLoop, LocalSession, OnlineSession, type Session } from './core/index.js';
import { DebugTools, HELP_HTML, HELP_HTML_2P, createTuningPanel } from './debug/index.js';
import {
  KEYS_SHARED_LEFT, KEYS_SHARED_RIGHT, KEYS_SOLO, KeyboardDevice, KeyboardSource, LocalInputs,
} from './input/index.js';
import { SimulatedServer, WebSocketConnection } from './net/index.js';
import { GameScene } from './render/GameScene.js';

/**
 * Composition root: the only module that knows every layer. Picks the
 * session (offline, simulated server, real server) and input sources from
 * the URL; everything else is the same in every mode.
 *
 *   (none)                          offline, ?players=2 for two on one keyboard
 *   ?net=sim&rtt=120&jitter=20&loss=5&bots=2   in-page server over a simulated bad network
 *   ?server=ws://localhost:8787     real server
 */
const $ = (id: string): HTMLElement => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
const num = (key: string, fallback: number): number => {
  const v = Number(params.get(key));
  return params.has(key) && Number.isFinite(v) ? v : fallback;
};
const now = (): number => performance.now();

const online = params.get('net') === 'sim' || params.has('server');
const players = !online && params.get('players') === '2' ? 2 : 1;

const keyboard = new KeyboardDevice(window);
const sources = players === 2
  ? [new KeyboardSource(keyboard, KEYS_SHARED_LEFT), new KeyboardSource(keyboard, KEYS_SHARED_RIGHT)]
  : [new KeyboardSource(keyboard, KEYS_SOLO)];
const inputs = new LocalInputs(sources, [keyboard]);
$('help').innerHTML = players === 2 ? HELP_HTML_2P : HELP_HTML;

const start = async (): Promise<void> => {
  const { session, map } = online ? await connectOnline() : startOffline();
  const loop = new GameLoop(session, inputs, undefined, now);
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#1d212b',
    scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    scene: [new GameScene(loop, [new DebugTools(session, map.labels, $('hud'))])],
  });
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      game.destroy(true);
      session.dispose();
      inputs.dispose();
    });
  }
  // Dev-only handle for poking at the running game from the console.
  if (import.meta.env.DEV) Object.assign(window, { wiz: { loop, session, inputs, game } });
};

function startOffline(): { session: Session; map: MapEntry } {
  const map = getMap(params.get('map') ?? 'playground');
  let session: LocalSession | null = null;
  const tuning = createTuningPanel($('panel'), {
    onChange: (overrides) => {
      try {
        session?.reconfigure(overrides);
      } catch (e) {
        console.error('[tuning]', e instanceof Error ? e.message : e);
      }
    },
  });
  session = new LocalSession({ map: map.def, localPlayers: players, config: tuning.overrides });
  return { session, map };
}

async function connectOnline(): Promise<{ session: Session; map: MapEntry }> {
  $('panel').hidden = true; // config comes from the server online
  let conn: Connection;
  const server = params.get('server');
  if (server) {
    conn = new WebSocketConnection(server);
  } else {
    const map = getMap(params.get('map') ?? 'playground');
    const rtt = num('rtt', 100);
    const sim = new SimulatedServer({
      mapId: map.id,
      map: map.def,
      bots: num('bots', 1),
      conditions: { latencyMs: rtt / 2, jitterMs: num('jitter', 10), loss: num('loss', 0) / 100 },
    });
    sim.start(now);
    conn = sim.connect();
    Object.assign(window, { wizServer: sim });
  }
  const session = new OnlineSession({ connection: conn, resolveMap: (id) => getMap(id).def, name: params.get('name') ?? 'player' });

  // Pump until the server has welcomed us and sent the first snapshot.
  const hud = $('hud');
  await new Promise<void>((resolve, reject) => {
    const poll = (): void => {
      session.pump(now());
      if (session.ready) return resolve();
      if (session.phase === 'closed') return reject(new Error(session.closeReason));
      hud.textContent = `connecting to ${server ?? 'simulated server'}…`;
      setTimeout(poll, 10);
    };
    poll();
  }).catch((e: unknown) => {
    hud.textContent = `could not connect: ${e instanceof Error ? e.message : String(e)}`;
    throw e;
  });
  return { session, map: getMap(session.mapId) };
}

void start();
