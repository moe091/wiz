import type { PlayerConfig } from './config.js';
import { idiv } from './fixed.js';
import type { AreaDef, CompiledMap } from './map.js';
import { emit, type StepContext } from './context.js';
import { nextInt, type RngState } from './rng.js';
import type { RulesConfig } from './rules.js';
import { NO_SIDE, type PlayerState, type ShrineState } from './state.js';

/*
 * Shrines: areas that sides claim by having more players in them than anybody
 * else. One at a time, first announced and then open until it is claimed.
 * Runs last in a step, when it is settled who is where and still alive.
 *
 * Progress belongs to one side. Another one has to undo it before making its
 * own, so with two sides it is a tug of war, and with more the same rule holds.
 */

/** The first shrine of a round, or null when the rules or the level have none. */
export function firstShrine(rules: RulesConfig, map: CompiledMap, rng: RngState): ShrineState | null {
  const n = map.shrines.length;
  return rules.shrines === 0 || n === 0 ? null : announce(nextInt(rng, n), rules.shrineFirstTicks, 0, NO_SIDE);
}

const announce = (area: number, opensIn: number, claims: number, lastSide: number): ShrineState =>
  ({ area, opensIn, side: NO_SIDE, progress: 0, pulse: 0, claims, lastSide, presence: [] });

/** Whether the middle of a player with its top left corner there is in an area. */
export function inArea(a: AreaDef, x: number, y: number, cfg: PlayerConfig): boolean {
  const cx = x + (cfg.width >> 1), cy = y + (cfg.height >> 1);
  return cx >= a.x && cx < a.x + a.w && cy >= a.y && cy < a.y + a.h;
}

const counts = (a: AreaDef, p: Readonly<PlayerState>, cfg: PlayerConfig): boolean =>
  p.side !== NO_SIDE && p.respawnTicks === 0 && inArea(a, p.x, p.y, cfg);

/** How many living players of each side are in an area, by side. */
export function playersInside(a: AreaDef, players: readonly Readonly<PlayerState>[], cfg: PlayerConfig): number[] {
  const inside: number[] = [];
  for (const p of players) if (counts(a, p, cfg)) add(inside, p.side, 1);
  return inside;
}

function add(list: number[], side: number, n: number): void {
  while (list.length <= side) list.push(0);
  list[side]! += n;
}

export function updateShrine(ctx: StepContext): void {
  const s = ctx.state.shrine, area = s && ctx.map.shrines[s.area];
  if (!s || !area) return;
  if (s.opensIn > 0) {
    if (--s.opensIn === 0) emit(ctx, 'shrineOpen', -1, -1, s.area);
    return;
  }
  for (const p of ctx.state.players) if (counts(area, p, ctx.cfg)) add(s.presence, p.side, 1);
  if (++s.pulse < ctx.rules.shrinePulseTicks) return;
  pulse(s, ctx.rules);
  if (s.progress >= ctx.rules.shrineFull) claim(ctx, s, area);
}

/** Moves the progress by what the players in the area did since the last pulse. */
function pulse(s: ShrineState, rules: RulesConfig): void {
  let side = NO_SIDE, most = 0, second = 0;
  s.presence.forEach((n, i) => {
    if (n > most) [side, most, second] = [i, n, most];
    else if (n > second) second = n;
  });
  s.presence = [];
  s.pulse = 0;
  if (most === 0) {
    s.progress = Math.max(0, s.progress - rules.shrineDecay);
  } else {
    const gain = idiv((most - second) * rules.shrineGain, rules.shrinePulseTicks);
    if (s.side === side || s.side === NO_SIDE) {
      s.progress += gain;
      s.side = side;
    } else {
      s.progress -= gain;
      if (s.progress < 0) {
        s.progress = -s.progress; // past neutral
        s.side = side;
      }
    }
  }
  if (s.progress === 0) s.side = NO_SIDE;
}

/** The side gets it, and another shrine is announced. */
function claim(ctx: StepContext, s: ShrineState, area: AreaDef): void {
  emit(ctx, 'shrineClaim', -1, s.side, s.area);
  for (const p of ctx.state.players) if (p.side === s.side && counts(area, p, ctx.cfg)) emit(ctx, 'shrineHelp', p.id, s.side, s.area);
  const n = ctx.map.shrines.length;
  const next = n < 2 ? s.area : (s.area + 1 + nextInt(ctx.state, n - 1)) % n; // never the same twice in a row
  ctx.state.shrine = announce(next, ctx.rules.shrineNextTicks, s.claims + 1, s.side);
}
