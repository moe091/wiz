import { SUBPX, pathOffset, type CompiledMap, type PlayerConfig, type PlayerState, type SimState } from '@wiz/sim';

/**
 * Everything a frame needs to draw, already interpolated and in pixels.
 * Built once per frame by the loop; renderers, cameras and overlays only read it.
 */
export interface RenderView {
  readonly map: CompiledMap;
  readonly playerConfig: PlayerConfig;
  readonly localPlayerIds: readonly number[];
  readonly tick: number;
  /** Interpolation factor between previous and current, in [0, 1]. */
  readonly alpha: number;
  readonly previous: Readonly<SimState>;
  readonly current: Readonly<SimState>;
  /** Interpolated top-left of each player in pixels, by id. */
  readonly players: ReadonlyMap<number, PlayerPose>;
  /** Interpolated offset of each kinematic solid in pixels, by solid index. */
  readonly solidOffsets: ReadonlyMap<number, Vec>;
}

export interface Vec {
  x: number;
  y: number;
}

export interface PlayerPose extends Vec {
  readonly state: Readonly<PlayerState>;
}

/** Larger jumps than this in one tick are teleports (respawn): snap instead of sliding across the map. */
const TELEPORT_WIDTHS = 4;

const tmpA = { x: 0, y: 0 };
const tmpB = { x: 0, y: 0 };

export function buildRenderView(
  map: CompiledMap,
  playerConfig: PlayerConfig,
  localPlayerIds: readonly number[],
  previous: Readonly<SimState>,
  current: Readonly<SimState>,
  alpha: number,
): RenderView {
  const lerp = (a: number, b: number): number => (a + (b - a) * alpha) / SUBPX;
  const teleport = playerConfig.width * TELEPORT_WIDTHS;

  const players = new Map<number, PlayerPose>();
  const before = new Map<number, Readonly<PlayerState>>();
  for (const p of previous.players) before.set(p.id, p);
  for (const p of current.players) {
    const q = before.get(p.id);
    const snap = !q || Math.abs(p.x - q.x) + Math.abs(p.y - q.y) > teleport;
    players.set(p.id, snap ? { x: p.x / SUBPX, y: p.y / SUBPX, state: p } : { x: lerp(q.x, p.x), y: lerp(q.y, p.y), state: p });
  }

  // Platforms are a pure function of the tick, so they interpolate exactly.
  const solidOffsets = new Map<number, Vec>();
  for (let i = map.staticCount; i < map.solids.length; i++) {
    const path = map.solids[i]!.path!;
    pathOffset(path, current.tick - 1, tmpA);
    pathOffset(path, current.tick, tmpB);
    solidOffsets.set(i, { x: lerp(tmpA.x, tmpB.x), y: lerp(tmpA.y, tmpB.y) });
  }

  return { map, playerConfig, localPlayerIds, tick: current.tick, alpha, previous, current, players, solidOffsets };
}
