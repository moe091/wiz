import { DEFAULT_MAP_ID } from '@wiz/maps';
import { TEST_LOBBY_ID, type LinkConditions } from '@wiz/protocol';
import { DEFAULT_BOT_DIFFICULTY, isBotDifficulty, type BotDifficulty } from '@wiz/server';
import type { GraphicsMode } from './render/WorldRenderer.js';

/** Which game to play and where it runs. */
export type GameMode =
  /** On this machine only, with one or two players on the keyboard. No rounds or scores. */
  | { readonly kind: 'offline'; readonly mapId: string; readonly players: 1 | 2 }
  /** A real game server inside this page, over a simulated network. */
  | {
      readonly kind: 'simulated'; readonly mapId: string; readonly bots: number; readonly link: LinkConditions;
      readonly roundSeconds: number; readonly intermissionSeconds: number;
    }
  /**
   * A lobby on a game server, which picks the level. The url and ticket come from the main server.
   * `link`: worse conditions to simulate on top of the real ones. `invite`: the address that lets friends join.
   */
  | { readonly kind: 'server'; readonly url: string; readonly ticket: string; readonly link: LinkConditions | null; readonly invite: string | null };

/** Settings that apply to any game. */
export interface GameSettings {
  readonly graphics: GraphicsMode;
  /** Plays for you, for testing. 'move' never shoots. */
  readonly autopilot: 'off' | 'move' | 'full';
  /** Of the bots this page runs: the simulated server's and the autopilot. A real server has its own setting. */
  readonly botDifficulty: BotDifficulty;
  /** Whether there is any debug UI at all: panels, keys, hitboxes. */
  readonly debug: boolean;
  /** Start with the debug UI hidden. */
  readonly cleanView: boolean;
}

/** Everything needed to start a game. */
export interface GameOptions extends GameSettings {
  readonly mode: GameMode;
  readonly playerName: string;
}

export interface UrlOptions {
  readonly settings: GameSettings;
  /** Null when the URL doesn't say. */
  readonly playerName: string | null;
  /** A game to go straight into, or null to show the menu. */
  readonly mode: GameMode | null;
  /** The lobby of a match we were invited to. The menu offers to join it. */
  readonly invitedTo: string | null;
  /** Conditions to simulate on top of real connections, also ones made from the menu. */
  readonly link: LinkConditions | null;
}

/**
 *   (none)                          the menu
 *   ?match=<id>                     the menu, offering to join a friend's match
 *   ?offline=1                      sandbox on this machine with the tuning panel; ?players=2 for two on one keyboard
 *   ?net=sim&rtt=120&jitter=20&loss=5&bots=2   in-page server over a simulated bad network
 *        &round=20&break=5          shorter rounds and intermissions (seconds)
 *   ?server=ws://localhost:8787     straight to a game server (&lobby=test); add rtt/jitter/loss to simulate a worse link on top
 *   &map=level1                     which level (a real server picks its own)
 *   &name=...                       player name
 *   &auto=1                         autopilot plays for you (runs, jumps, shoots); auto=move never shoots
 *   &difficulty=easy                bots of net=sim and the autopilot: easy, medium (default) or hard
 *   &clean=1, &clean=0              without or with debug UI (U switches it); also works with the menu
 *   &gfx=debug                      draw exact hitboxes instead of character art
 *
 * @param build what this page was built with: whether the debug UI exists, and is hidden unless the URL says otherwise
 */
export function optionsFromUrl(params: URLSearchParams, build: { readonly debug: boolean; readonly clean: boolean }): UrlOptions {
  const auto = params.get('auto'), clean = params.get('clean'), difficulty = params.get('difficulty');
  return {
    settings: {
      graphics: build.debug && params.get('gfx') === 'debug' ? 'debug' : 'sprites',
      autopilot: auto === null || auto === '0' || auto === 'false' ? 'off' : auto === 'move' ? 'move' : 'full',
      botDifficulty: isBotDifficulty(difficulty) ? difficulty : DEFAULT_BOT_DIFFICULTY,
      debug: build.debug,
      cleanView: !build.debug || (clean === null ? build.clean : clean !== '0' && clean !== 'false'),
    },
    playerName: params.get('name'),
    mode: modeFromUrl(params),
    invitedTo: params.get(INVITE_PARAM) || null,
    link: extraLink(params),
  };
}

const INVITE_PARAM = 'match';

/** The page's address with an invitation to a match in it, or with none. Everything else stays. */
export function withInvite(href: string, lobbyId: string | null): string {
  const url = new URL(href);
  if (lobbyId === null) url.searchParams.delete(INVITE_PARAM);
  else url.searchParams.set(INVITE_PARAM, lobbyId);
  return url.href;
}

/** What friends are sent: the bare page and the match, without our own settings. */
export const inviteLink = (href: string, lobbyId: string): string => withInvite(new URL(new URL(href).pathname, href).href, lobbyId);

function number(params: URLSearchParams, key: string, fallback: number): number {
  const v = Number(params.get(key));
  return params.has(key) && Number.isFinite(v) ? v : fallback;
}

/** One-way conditions from ?rtt (ms, round trip), ?jitter (ms) and ?loss (%). */
function linkFromUrl(params: URLSearchParams, rtt: number, jitter: number): LinkConditions {
  return {
    latencyMs: number(params, 'rtt', rtt) / 2,
    jitterMs: number(params, 'jitter', jitter),
    loss: number(params, 'loss', 0) / 100,
  };
}

/** Conditions to add to a real link, if any were asked for. */
function extraLink(params: URLSearchParams): LinkConditions | null {
  return ['rtt', 'jitter', 'loss'].some((k) => params.has(k)) ? linkFromUrl(params, 0, 0) : null;
}

function modeFromUrl(params: URLSearchParams): GameMode | null {
  const mapId = params.get('map') ?? DEFAULT_MAP_ID;
  const url = params.get('server');
  if (url) return { kind: 'server', url, ticket: params.get('lobby') ?? TEST_LOBBY_ID, link: extraLink(params), invite: null };
  // An empty ?server= has always meant the simulated one.
  if (params.has('server') || params.get('net') === 'sim') {
    return {
      kind: 'simulated', mapId, bots: number(params, 'bots', 1), link: linkFromUrl(params, 100, 10),
      roundSeconds: Math.max(1, number(params, 'round', 300)), intermissionSeconds: Math.max(1, number(params, 'break', 15)),
    };
  }
  if (['offline', 'players', 'map'].some((k) => params.has(k))) return { kind: 'offline', mapId, players: params.get('players') === '2' ? 2 : 1 };
  return null;
}
