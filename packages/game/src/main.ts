import Phaser from 'phaser';
import { getMap, type MapEntry } from '@wiz/maps';
import { ConditionedConnection, type Connection } from '@wiz/protocol';
import { GameLoop, LocalSession, OnlineSession, type Session } from './core/index.js';
import { DebugTools, HELP_HTML, HELP_HTML_2P, createLookPanel, createTuningPanel } from './debug/index.js';
import {
  AutopilotSource, KEYS_SHARED_LEFT, KEYS_SHARED_RIGHT, KEYS_SOLO, KeyboardDevice, KeyboardSource, LocalInputs, MOUSE_SOLO,
  PointerDevice, type InputSource,
} from './input/index.js';
import { optionsFromUrl, type GameMode, type GameOptions } from './launch.js';
import { SimulatedServer, WebSocketConnection } from './net/index.js';
import { PLAYER_CHARACTER } from './render/anim/characters.js';
import { GameScene } from './render/GameScene.js';
import { THEMES } from './render/world/themes/index.js';

/**
 * Composition root: the only module that knows every layer. Turns
 * GameOptions into a running game: picks the session and input sources;
 * everything else is the same in every mode.
 */
const $ = (id: string): HTMLElement => document.getElementById(id)!;
const now = (): number => performance.now();

/** A session and the level it plays. */
interface Playing {
  readonly session: Session;
  readonly level: MapEntry;
}

/** Undoes what starting a game set up, newest first. */
type Cleanup = (() => void)[];

/** Starts a game. Resolves, once it is running, to a function that ends it. */
async function startGame(options: GameOptions): Promise<() => void> {
  const cleanup: Cleanup = [];
  const stop = (): void => {
    for (const f of cleanup.splice(0).reverse()) f();
  };
  try {
    await run(options, cleanup);
  } catch (e) {
    stop();
    throw e;
  }
  return stop;
}

async function run({ mode, playerName, graphics, autopilot }: GameOptions, cleanup: Cleanup): Promise<void> {
  const twoPlayers = mode.kind === 'offline' && mode.players === 2;
  $('help').innerHTML = twoPlayers ? HELP_HTML_2P : HELP_HTML;

  // Mouse aim needs the player's on-screen position, known once the scene runs.
  let scene: GameScene | null = null;
  let aimPlayer = 0;
  const keyboard = new KeyboardDevice(window), pointer = new PointerDevice($('game'));
  const sources: InputSource[] = twoPlayers
    ? [new KeyboardSource(keyboard, KEYS_SHARED_LEFT), new KeyboardSource(keyboard, KEYS_SHARED_RIGHT)]
    : autopilot !== 'off'
      ? [new AutopilotSource({ shoot: autopilot === 'full', sense: () => scene?.surroundings(aimPlayer) ?? null })]
      : [new KeyboardSource(keyboard, KEYS_SOLO, { device: pointer, bindings: MOUSE_SOLO, origin: () => scene?.aimOrigin(aimPlayer) ?? null })];
  const inputs = new LocalInputs(sources, [keyboard, pointer]);
  cleanup.push(() => inputs.dispose());

  const { session, level } = mode.kind === 'offline' ? startOffline(mode) : await joinMatch(connect(mode, cleanup), playerName);
  cleanup.push(() => session.dispose());
  aimPlayer = session.localPlayerIds[0] ?? 0;

  const loop = new GameLoop(session, inputs, undefined, now);
  const gameScene = new GameScene({
    loop, level, graphics, character: PLAYER_CHARACTER, layers: [new DebugTools(session, level.labels, $('hud'))],
  });
  scene = gameScene;
  if (graphics === 'sprites') {
    const panel = createLookPanel($('look'), level.theme, THEMES[level.theme].look, (look) => gameScene.setLook(look));
    cleanup.push(() => panel.dispose());
  }
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#1d212b',
    scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    scene: [gameScene],
  });
  cleanup.push(() => game.destroy(true));
  // Dev-only handle for poking at the running game from the console.
  if (import.meta.env.DEV) Object.assign(window, { wiz: { loop, session, inputs, game } });
}

function startOffline({ mapId, players }: Extract<GameMode, { kind: 'offline' }>): Playing {
  const level = getMap(mapId);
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
  session = new LocalSession({ map: level.def, localPlayers: players, config: tuning.overrides });
  return { session, level };
}

/** Opens the line to a server, or to one simulated in this page. */
function connect(mode: Exclude<GameMode, { kind: 'offline' }>, cleanup: Cleanup): Connection {
  $('hud').textContent = `connecting to ${mode.kind === 'server' ? mode.url : 'simulated server'}…`;
  if (mode.kind === 'simulated') {
    const level = getMap(mode.mapId);
    const server = new SimulatedServer({ mapId: level.id, map: level.def, bots: mode.bots, conditions: mode.link });
    server.start(now);
    cleanup.push(() => server.stop());
    Object.assign(window, { wizServer: server });
    return server.connect();
  }
  const socket = new WebSocketConnection(mode.url);
  if (!mode.link) return socket;
  // Simulated latency/jitter/loss on top of the real link, both ways.
  const lagged = new ConditionedConnection(socket, { up: mode.link, seed: Date.now() | 0 }, now());
  const timer = setInterval(() => lagged.update(now()), 1);
  cleanup.push(() => clearInterval(timer));
  return lagged;
}

/** Joins the match at the other end, which says which level it is playing. */
async function joinMatch(connection: Connection, name: string): Promise<Playing> {
  $('panel').hidden = true; // config comes from the server online
  const session = new OnlineSession({ connection, resolveMap: (id) => getMap(id).def, name });
  // Pump until the server has welcomed us and sent the first snapshot.
  await new Promise<void>((resolve, reject) => {
    const poll = (): void => {
      session.pump(now());
      if (session.ready) return resolve();
      if (session.phase === 'closed') return reject(new Error(`could not connect: ${session.closeReason}`));
      setTimeout(poll, 10);
    };
    poll();
  });
  return { session, level: getMap(session.mapId) };
}

startGame(optionsFromUrl(new URLSearchParams(location.search))).then(
  (stop) => import.meta.hot?.dispose(stop),
  (e: unknown) => {
    $('hud').textContent = e instanceof Error ? e.message : String(e);
    console.error(e);
  },
);
