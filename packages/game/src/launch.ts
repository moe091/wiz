import { DEFAULT_MAP_ID } from '@wiz/maps';
import type { LinkConditions } from '@wiz/protocol';
import type { GraphicsMode } from './render/WorldRenderer.js';

/** Which game to play and where it runs. */
export type GameMode =
  /** On this machine only, with one or two players on the keyboard. */
  | { readonly kind: 'offline'; readonly mapId: string; readonly players: 1 | 2 }
  /** A real match server inside this page, over a simulated network. */
  | { readonly kind: 'simulated'; readonly mapId: string; readonly bots: number; readonly link: LinkConditions }
  /** A match server elsewhere, which picks the level. `link`: worse conditions to simulate on top of the real ones. */
  | { readonly kind: 'server'; readonly url: string; readonly link: LinkConditions | null };

/** Everything needed to start a game. Comes from the URL for now; a menu can build the same thing. */
export interface GameOptions {
  readonly mode: GameMode;
  readonly playerName: string;
  readonly graphics: GraphicsMode;
  /** Plays for you, for testing. 'move' never shoots. */
  readonly autopilot: 'off' | 'move' | 'full';
}

/**
 *   (none)                          offline, ?players=2 for two on one keyboard
 *   ?net=sim&rtt=120&jitter=20&loss=5&bots=2   in-page server over a simulated bad network
 *   ?server=ws://localhost:8787     real server; add rtt/jitter/loss to simulate a worse link on top
 *   &map=level1                     which level (a real server picks its own)
 *   &name=...                       player name
 *   &auto=1                         autopilot plays for you (runs, jumps, shoots); auto=move never shoots
 *   &gfx=debug                      draw exact hitboxes instead of character art
 */
export function optionsFromUrl(params: URLSearchParams): GameOptions {
  const auto = params.get('auto');
  return {
    mode: modeFromUrl(params),
    playerName: params.get('name') ?? 'player',
    graphics: params.get('gfx') === 'debug' ? 'debug' : 'sprites',
    autopilot: auto === null || auto === '0' || auto === 'false' ? 'off' : auto === 'move' ? 'move' : 'full',
  };
}

function modeFromUrl(params: URLSearchParams): GameMode {
  const num = (key: string, fallback: number): number => {
    const v = Number(params.get(key));
    return params.has(key) && Number.isFinite(v) ? v : fallback;
  };
  /** One-way conditions from ?rtt (ms, round trip), ?jitter (ms) and ?loss (%). */
  const link = (rtt: number, jitter: number): LinkConditions => ({
    latencyMs: num('rtt', rtt) / 2,
    jitterMs: num('jitter', jitter),
    loss: num('loss', 0) / 100,
  });
  const mapId = params.get('map') ?? DEFAULT_MAP_ID;
  const url = params.get('server');
  if (url) return { kind: 'server', url, link: ['rtt', 'jitter', 'loss'].some((k) => params.has(k)) ? link(0, 0) : null };
  // An empty ?server= has always meant the simulated one.
  if (params.has('server') || params.get('net') === 'sim') return { kind: 'simulated', mapId, bots: num('bots', 1), link: link(100, 10) };
  return { kind: 'offline', mapId, players: params.get('players') === '2' ? 2 : 1 };
}
