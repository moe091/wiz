import {
  SUBPX, dropStart, hitTail, isCastable, pathOffset, projectileKey, strokeDrops, strokeKey, spellOf, statsOf, playersInside, type AreaDef, type CompiledMap, type PlayerConfig, type PlayerState, type ProjectileState,
  type ShrineState, type SimConfig, type SimState, type SpellDef,
} from '@wiz/sim';

/**
 * Everything a frame needs to draw, already interpolated and in pixels.
 * Built by the session each frame; renderers, cameras and overlays only read
 * it. Where each pose came from (local sim, prediction, snapshot buffer) is
 * the session's business.
 */
export interface RenderView {
  readonly map: CompiledMap;
  /** What all players share, such as their size. */
  readonly playerConfig: PlayerConfig;
  /** One player's own stats, upgrades included. */
  readonly statsOf: (p: Readonly<PlayerState>) => PlayerConfig;
  /** A spell as a player casts it, upgrades included; without the player, as it is. */
  readonly spellOf: (p: Readonly<PlayerState> | undefined, spell: number) => SpellDef | undefined;
  readonly localPlayerIds: readonly number[];
  /** Tick of the newest state shown (the predicted tick online). */
  readonly tick: number;
  /** Interpolated top-left of each player in pixels, by id. */
  readonly players: ReadonlyMap<number, PlayerPose>;
  /** Interpolated offset of each kinematic solid in pixels, by solid index. */
  readonly solidOffsets: ReadonlyMap<number, Vec>;
  /** Projectiles in flight, centre in pixels. */
  readonly projectiles: readonly ProjectilePose[];
  /** Spells being drawn, or drawn and still going off. */
  readonly strokes: readonly StrokePose[];
  /** Every spell without upgrades, indexed by SpellId. */
  readonly spells: readonly SpellDef[];
  /** Names to show over players, by id. Players without one show none. */
  readonly names: ReadonlyMap<number, string>;
  /** The shrine being fought over or announced, or null. Online as the server last said: who is inside can't be predicted. */
  readonly shrine: ShrineView | null;
}

export interface ShrineView {
  readonly state: Readonly<ShrineState>;
  /** 0 to 1, for state.side. */
  readonly progress: number;
  /** Where it is, in pixels. */
  readonly area: AreaDef;
  /** Living players inside, by side. */
  readonly inside: readonly number[];
}

/** Any of a level's shrine areas, in pixels. */
export function areaPx({ x, y, w, h }: AreaDef): AreaDef {
  return { x: x / SUBPX, y: y / SUBPX, w: w / SUBPX, h: h / SUBPX };
}

export function shrineView(map: CompiledMap, config: SimConfig, state: Readonly<SimState> | undefined): ShrineView | null {
  const shrine = state?.shrine, area = shrine && map.shrines[shrine.area];
  if (!state || !shrine || !area) return null;
  return { state: shrine, progress: shrine.progress / config.rules.shrineFull, area: areaPx(area), inside: playersInside(area, state.players, config.player) };
}

export interface ProjectilePose extends Vec {
  /** Stable across frames and corrections (projectileKey). 'explode' events make the same from player and value. */
  readonly key: string;
  readonly state: Readonly<ProjectileState>;
  /** Side of its square hitbox against players, in pixels, and how much further up that reaches. */
  readonly size: number;
  readonly tail: number;
  /** The spell as its caster casts it. Undefined if there is no such spell. */
  readonly def: SpellDef | undefined;
  /** Height it fell from, if it is one that just drops. */
  readonly top: number;
}

/** The path of a drawn spell, in pixels. */
export interface StrokePose {
  /** Stable across frames and corrections (owner:startTick). */
  readonly key: string;
  readonly owner: number;
  /** SpellId, and the spell as its caster casts it. */
  readonly spell: number;
  readonly def: SpellDef;
  readonly path: readonly Vec[];
  /** Where its projectiles will appear, in order. While drawing: if it were cast now, empty as long as it can't be. */
  readonly drops: readonly Vec[];
  /** (Fractional) ticks since it was cast, or -1 while drawing. */
  readonly sinceCast: number;
}

export interface Vec {
  x: number;
  y: number;
}

export interface PlayerPose extends Vec {
  /** The newer of the two states the pose was interpolated from. */
  readonly state: Readonly<PlayerState>;
  /** Tick of that state: online, other players are shown a little in the past. */
  readonly tick: number;
}

/** Larger jumps than this in one step are teleports (respawn): snap instead of sliding across the map. */
const TELEPORT_WIDTHS = 4;

/**
 * Adds interpolated poses for players in `curr` (optionally only `ids`) to `out`.
 * Players missing from `prev` or that teleported are drawn at `curr`.
 */
export function interpolatePlayers(
  prev: Readonly<SimState>,
  curr: Readonly<SimState>,
  alpha: number,
  cfg: PlayerConfig,
  out: Map<number, PlayerPose>,
  filter?: (id: number) => boolean,
): void {
  const teleport = cfg.width * TELEPORT_WIDTHS;
  for (const p of curr.players) {
    if (filter && !filter(p.id)) continue;
    const q = prev.players.find((x) => x.id === p.id);
    if (!q || Math.abs(p.x - q.x) + Math.abs(p.y - q.y) > teleport) {
      out.set(p.id, { x: p.x / SUBPX, y: p.y / SUBPX, state: p, tick: curr.tick });
    } else {
      out.set(p.id, { x: (q.x + (p.x - q.x) * alpha) / SUBPX, y: (q.y + (p.y - q.y) * alpha) / SUBPX, state: p, tick: curr.tick });
    }
  }
}

const tmpA = { x: 0, y: 0 };
const tmpB = { x: 0, y: 0 };

/** Platforms are a pure function of the tick, so they interpolate exactly between tick-1 and tick. */
export function platformOffsets(map: CompiledMap, tick: number, alpha: number): Map<number, Vec> {
  const out = new Map<number, Vec>();
  for (let i = map.staticCount; i < map.solids.length; i++) {
    const path = map.solids[i]!.path!;
    pathOffset(path, tick - 1, tmpA);
    pathOffset(path, tick, tmpB);
    out.set(i, { x: (tmpA.x + (tmpB.x - tmpA.x) * alpha) / SUBPX, y: (tmpA.y + (tmpB.y - tmpA.y) * alpha) / SUBPX });
  }
  return out;
}

/** Projectiles of `curr`, interpolated from `prev` where they existed already. */
export function interpolateProjectiles(
  prev: Readonly<SimState>,
  curr: Readonly<SimState>,
  alpha: number,
  config: SimConfig,
): ProjectilePose[] {
  const before = new Map<string, Readonly<ProjectileState>>();
  for (const q of prev.projectiles) before.set(projectileKey(q), q);
  const out: ProjectilePose[] = [];
  for (const q of curr.projectiles) {
    const key = projectileKey(q);
    const b = before.get(key);
    const x = b ? b.x + (q.x - b.x) * alpha : q.x, y = b ? b.y + (q.y - b.y) * alpha : q.y;
    const def = spellOf(config, curr.players.find((p) => p.id === q.owner), q.spell), top = def ? dropStart(q, def) : y;
    out.push({
      key, state: q, def, x: x / SUBPX, y: y / SUBPX, top: top / SUBPX,
      size: (def?.size ?? 0) / SUBPX, tail: (def ? hitTail(def, top, y) : 0) / SUBPX,
    });
  }
  return out;
}

/** Strokes of `curr`; the end of one still being drawn moves smoothly between ticks. */
export function strokePoses(prev: Readonly<SimState>, curr: Readonly<SimState>, alpha: number, config: SimConfig): StrokePose[] {
  return curr.strokes.flatMap((k) => {
    const def = spellOf(config, curr.players.find((p) => p.id === k.owner), k.spell);
    if (!def) return [];
    const key = strokeKey(k), drawing = k.castTick < 0, path: Vec[] = [];
    for (let i = 0; i < k.points.length; i += 2) path.push({ x: k.points[i]! / SUBPX, y: k.points[i + 1]! / SUBPX });
    const before = drawing ? prev.strokes.find((q) => strokeKey(q) === key)?.points : undefined, tip = path.at(-1);
    if (before && before.length > 0 && tip) {
      const x = before.at(-2)! / SUBPX, y = before.at(-1)! / SUBPX;
      tip.x = x + (tip.x - x) * alpha;
      tip.y = y + (tip.y - y) * alpha;
    }
    const drops = (!drawing || isCastable(k, curr.tick - k.startTick, def)) ? strokeDrops(k.points, def.drawCount) : [];
    return {
      key, owner: k.owner, spell: k.spell, def, path, drops: drops.map(([x, y]) => ({ x: x / SUBPX, y: y / SUBPX })),
      sinceCast: drawing ? -1 : Math.max(0, curr.tick - k.castTick - 1 + alpha),
    };
  });
}

const NO_NAMES: ReadonlyMap<number, string> = new Map();

/** View of a single simulation stepping from `previous` to `current`. */
export function buildRenderView(
  map: CompiledMap,
  config: SimConfig,
  localPlayerIds: readonly number[],
  previous: Readonly<SimState>,
  current: Readonly<SimState>,
  alpha: number,
): RenderView {
  const players = new Map<number, PlayerPose>();
  const { player: playerConfig, spells } = config;
  interpolatePlayers(previous, current, alpha, playerConfig, players);
  return {
    map, playerConfig, statsOf: (p) => statsOf(config, p), spellOf: (p, spell) => spellOf(config, p, spell), spells, localPlayerIds, tick: current.tick, players,
    solidOffsets: platformOffsets(map, current.tick, alpha),
    projectiles: interpolateProjectiles(previous, current, alpha, config),
    strokes: strokePoses(previous, current, alpha, config),
    names: NO_NAMES, shrine: shrineView(map, config, current),
  };
}
