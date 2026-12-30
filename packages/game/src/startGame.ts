import Phaser from 'phaser';
import { getMap, type MapEntry } from '@wiz/maps';
import { ConditionedConnection, TEST_LOBBY_ID, type Connection } from '@wiz/protocol';
import { Button, TICK_RATE } from '@wiz/sim';
import { pathfinder, senseFor, type BotDifficulty, type BotSense } from '@wiz/server';
import { GameSounds, MatchSounds, type SoundOut } from './audio/index.js';
import { sideCss, sideLook } from './core/modes.js';
import { GameLoop, LobbyClient, LocalSession, type Session } from './core/index.js';
import { DebugTools, HELP_HTML, HELP_HTML_2P, createLookPanel, createTuningPanel, setCleanView } from './debug/index.js';
import {
  AutopilotSource, KEYS_SHARED_LEFT, KEYS_SHARED_RIGHT, KEYS_SOLO, KeyboardDevice, KeyboardSource, LocalInputs, MOUSE_AIMED, MOUSE_SOLO, keyHints,
  PointerDevice, type InputSource,
} from './input/index.js';
import type { GameMode, GameOptions } from './launch.js';
import { SimulatedServer, WebSocketConnection } from './net/index.js';
import { PLAYER_CHARACTER } from './render/anim/characters.js';
import { GameScene, type SceneLayer } from './render/GameScene.js';
import { THEMES } from './render/world/themes/index.js';
import { AbilityBar, ConnectionWarning, DraftUi, HurtPulse, KillBanner, MatchEndUi, MatchUi, RoomUi, ShrineUi } from './ui/index.js';

/**
 * Composition root of a game: the only module that knows every layer. Turns
 * GameOptions into a running game: picks the session and input sources;
 * everything else is the same in every mode.
 */
const $ = (id: string): HTMLElement => document.getElementById(id)!;
const now = (): number => performance.now();

/** Undoes what starting a game set up, newest first. */
type Cleanup = (() => void)[];

/**
 * Starts a game. Resolves, once it is running, to a function that ends it.
 * @param sound plays its sounds
 * @param onExit the game is over for the player: they left (no reason), or lost the connection. Already cleaned up.
 */
export async function startGame(options: GameOptions, sound: SoundOut, onExit: (reason: string | null) => void): Promise<() => void> {
  const cleanup: Cleanup = [];
  let running = false;
  const stop = (): void => {
    running = false;
    for (const f of cleanup.splice(0).reverse()) f();
  };
  const exit = (reason: string | null): void => {
    if (!running) return;
    stop();
    onExit(reason);
  };
  try {
    const stage = new Stage(options, sound, cleanup);
    if (options.mode.kind === 'offline') startOffline(options.mode, stage, cleanup);
    // From a timer: never tear the game down in the middle of one of its own frames.
    else await playOnline(options.mode, options.botDifficulty, options.playerName, stage, sound, cleanup, (reason) => setTimeout(() => exit(reason), 0));
    document.body.classList.add('in-game');
    cleanup.push(() => document.body.classList.remove('in-game'));
    running = true;
  } catch (e) {
    stop();
    throw e;
  }
  return stop;
}

/** The canvas and the controls. Plays one session at a time, on whatever level it is on. */
class Stage {
  private game: Phaser.Game | null = null;
  private scene: GameScene | null = null;
  /** The level the scene was built for. */
  private level: MapEntry | null = null;
  private lookPanel: { dispose(): void } | null = null;
  private readonly inputs: LocalInputs;
  private readonly hurt: HurtPulse;
  private readonly banner: KillBanner;
  private readonly shrine: ShrineUi;
  private readonly sounds: GameSounds;
  private aimPlayer = 0;
  /** The autopilot's way around the level. */
  private readonly finds = pathfinder(Date.now() | 0);

  constructor(private readonly options: GameOptions, sound: SoundOut, cleanup: Cleanup) {
    this.sounds = new GameSounds(sound);
    cleanup.push(() => this.sounds.reset());
    const { mode, autopilot, botDifficulty, cleanView } = options;
    if (cleanView) setCleanView(true);
    const twoPlayers = mode.kind === 'offline' && mode.players === 2;
    $('help').innerHTML = twoPlayers ? HELP_HTML_2P : HELP_HTML;
    // Mouse aim needs the player's on-screen position, known once a scene runs.
    const keyboard = new KeyboardDevice(window), pointer = new PointerDevice($('game'));
    const sources: InputSource[] = twoPlayers
      ? [new KeyboardSource(keyboard, KEYS_SHARED_LEFT), new KeyboardSource(keyboard, KEYS_SHARED_RIGHT)]
      : autopilot !== 'off'
        ? [new AutopilotSource({ shoot: autopilot === 'full', difficulty: botDifficulty, sense: () => this.sense() })]
        : [new KeyboardSource(keyboard, KEYS_SOLO, {
          device: pointer, bindings: MOUSE_SOLO, aimed: MOUSE_AIMED,
          origin: () => this.scene?.aimOrigin(this.aimPlayer) ?? null, toWorld: (x, y) => this.scene?.toWorld(x, y) ?? null,
        })];
    this.inputs = new LocalInputs(sources, [keyboard, pointer]);
    const abilities = new AbilityBar($('ui')), hints = twoPlayers ? [keyHints(KEYS_SHARED_LEFT), keyHints(KEYS_SHARED_RIGHT)] : [keyHints(KEYS_SOLO, MOUSE_SOLO)];
    this.hurt = new HurtPulse($('ui'));
    this.banner = new KillBanner($('ui'));
    this.shrine = new ShrineUi($('ui'));
    cleanup.push(() => this.hurt.dispose(), () => this.banner.dispose(), () => this.shrine.dispose());
    cleanup.push(everyFrame(() => abilities.update((this.scene?.abilities() ?? [])
      .map((a) => ({ ...a, main: a.button === Button.Dash, hints: hints[a.local]?.get(a.button) ?? [] }))
      .filter((a) => a.icon || a.hints.length > 0))), () => abilities.dispose());
    cleanup.push(() => {
      this.lookPanel?.dispose();
      this.game?.destroy(true);
      this.inputs.dispose();
    });
  }

  /** Tells the UI what happens to local players: damage taken, kills and deaths, and to the shrines. */
  private feedbackLayer(level: MapEntry): SceneLayer {
    const shrineName = (area: number): string => level.shrineNames?.[area] ?? 'Shrine';
    return {
      create: () => {},
      update: ({ view, events }, frameMs) => {
        const taken = events.reduce((sum, e) => sum + (e.type === 'hit' && view.localPlayerIds.includes(e.player) ? e.value : 0), 0);
        const me = view.players.get(this.aimPlayer)?.state;
        this.hurt.update(me ? taken / view.statsOf(me).maxHp : 0, frameMs);
        this.banner.respawning(me && me.respawnTicks > 0 ? Math.ceil(me.respawnTicks / TICK_RATE) : null);
        const { shrine } = view;
        this.shrine.update(me ? shrine : null, shrine ? shrineName(shrine.state.area) : '', new Set([...view.players.values()].map((p) => p.state.side)).size, this.scene?.shrinePointer(this.aimPlayer) ?? null);
        const name = (id: number): string => view.names.get(id) ?? `Player ${id + 1}`;
        for (const e of events) {
          if (e.type === 'shrineOpen') this.banner.announce(`The ${shrineName(e.value)} is open`);
          if (e.type === 'shrineClaim') this.banner.announce(`${sideLook(e.other).name} claimed the ${shrineName(e.value)}`, sideCss(e.other));
          if (e.type !== 'death') continue;
          const credited = e.other >= 0 && e.other !== e.player;
          if (view.localPlayerIds.includes(e.player)) this.banner.died(credited ? name(e.other) : null);
          else if (view.localPlayerIds.includes(e.other)) this.banner.killed(name(e.player));
        }
      },
    };
  }

  /** What there is to hear, from the middle of the screen. After the camera, which moves first. */
  private soundLayer(): SceneLayer {
    let ear: { readonly x: number; readonly y: number } | null = null;
    return {
      create: (scene) => (ear = scene.cameras.main.midPoint),
      update: ({ view, events }) => ear && this.sounds.update(view, events, now(), ear),
    };
  }

  /** What the autopilot goes by. */
  private sense(): BotSense | null {
    const view = this.scene?.view;
    if (!view || !this.scene) return null;
    const nav = this.finds(this.scene.loop.session.map, view.playerConfig);
    return senseFor([...view.players.values()].map((p) => p.state), this.aimPlayer, view.playerConfig, view.spellOf, nav, view.shrine?.state);
  }

  /** Builds a level ahead of time, showing it empty. That freezes the page for a moment, so do it when nobody is playing. */
  prepare(level: MapEntry): void {
    if (this.level !== level) this.show(new LocalSession({ map: level.def, localPlayers: 0 }), level);
  }

  show(session: Session, level: MapEntry): void {
    this.aimPlayer = session.localPlayerIds[0] ?? 0;
    this.sounds.reset();
    if (this.scene && this.level === level) this.scene.setSession(session);
    else this.build(session, level);
    // Dev-only handle for poking at the running game from the console.
    if (import.meta.env.DEV) Object.assign(window, { wiz: { loop: this.scene?.loop, session, inputs: this.inputs, game: this.game } });
  }

  private build(session: Session, level: MapEntry): void {
    const { graphics, debug } = this.options;
    const loop = new GameLoop(session, this.inputs, undefined, now);
    const scene = new GameScene({
      loop, level, graphics, character: PLAYER_CHARACTER, 
      layers: [this.feedbackLayer(level), this.soundLayer(), ...(debug ? [new DebugTools(level.labels, $('hud'))] : [])],
    });
    this.lookPanel?.dispose();
    if (debug && graphics === 'sprites') {
      this.lookPanel = createLookPanel($('look'), level.theme, THEMES[level.theme].look, (look) => scene.setLook(look));
    }
    if (this.game) {
      // Same canvas, new scene: creating a WebGL context per round would run into the browser's limit.
      this.game.scene.remove('game');
      this.game.scene.add('game', scene, true);
    } else {
      this.game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: 'game',
        backgroundColor: '#000', // bars beside the view on very long or tall screens
        scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
        scene: [scene],
      });
    }
    this.scene = scene;
    this.level = level;
  }
}

function startOffline({ mapId, players }: Extract<GameMode, { kind: 'offline' }>, stage: Stage, cleanup: Cleanup): void {
  const level = getMap(mapId);
  let session: LocalSession | null = null;
  $('panel').hidden = false;
  cleanup.push(() => ($('panel').hidden = true));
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
  stage.show(session, level);
}

/** Joins a lobby and plays its rounds until the player leaves or the connection ends. Resolves once there is something to show. */
async function playOnline(
  mode: Exclude<GameMode, { kind: 'offline' }>, botDifficulty: BotDifficulty, name: string, stage: Stage, sound: SoundOut, cleanup: Cleanup, onExit: (reason: string | null) => void,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let left = false;
    cleanup.push(() => (left = true));
    // After the screen that says so has had a frame to appear over the old level.
    const prepare = (mapId: string): void => void setTimeout(() => {
      if (!left && !lobby.playing) stage.prepare(getMap(mapId)); // unless the round has started already
    }, 100);
    const lobby = new LobbyClient({
      connection: connect(mode, botDifficulty, cleanup),
      ticket: mode.kind === 'server' ? mode.ticket : TEST_LOBBY_ID,
      name,
      resolveMap: (id) => getMap(id).def,
      onNextMap: prepare,
      onWaiting: (mapId) => {
        prepare(mapId);
        resolve();
      },
      // Outside the current frame: the scene it replaces may be the one drawing right now.
      onRound: (session) => setTimeout(() => {
        if (left) return;
        stage.show(session, getMap(session.mapId));
        resolve();
      }, 0),
      onClosed: (reason) => {
        reject(new Error(`Could not join: ${reason}`)); // ignored if we were already in
        onExit(`Disconnected: ${reason}`);
      },
    });
    cleanup.push(() => lobby.dispose());
    // Each shows itself when it is its turn.
    const leave = (): void => onExit(null), parent = $('ui');
    const match = new MatchUi(parent, lobby, leave), draft = new DraftUi(parent, lobby), end = new MatchEndUi(parent, lobby), warning = new ConnectionWarning(parent, lobby);
    const room = new RoomUi(parent, lobby, { invite: mode.kind === 'server' ? mode.invite : null, onLeave: leave });
    const sounds = new MatchSounds(sound);
    cleanup.push(() => [match, draft, end, room, warning].forEach((ui) => ui.dispose()), everyFrame(() => {
      match.update(now());
      draft.update(now());
      end.update();
      room.update();
      warning.update();
      sounds.update(lobby);
    }));
    if (import.meta.env.DEV) Object.assign(window, { wizLobby: lobby });
    // Also runs before the first frame and while the tab is hidden; see LobbyClient.pump.
    lobby.pump(now());
    const timer = setInterval(() => lobby.pump(now()), 100);
    cleanup.push(() => clearInterval(timer));
  });
}

/** Calls `draw` now and on every frame, until the returned function is called. */
function everyFrame(draw: () => void): () => void {
  let frame = 0;
  const next = (): void => {
    draw();
    frame = requestAnimationFrame(next);
  };
  next();
  return () => cancelAnimationFrame(frame);
}

/** Opens the line to a game server, or to one simulated in this page. */
function connect(mode: Exclude<GameMode, { kind: 'offline' }>, botDifficulty: BotDifficulty, cleanup: Cleanup): Connection {
  if (mode.kind === 'simulated') {
    const server = new SimulatedServer({
      level: getMap(mode.mapId), bots: mode.bots, botDifficulty, conditions: mode.link,
      roundSeconds: mode.roundSeconds, intermissionSeconds: mode.intermissionSeconds,
    });
    server.start(now);
    cleanup.push(() => server.stop());
    if (import.meta.env.DEV) Object.assign(window, { wizServer: server });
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
