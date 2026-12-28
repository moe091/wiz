import { isIn, isTarget, rewindFor, rewoundPosition, sideOf, splash, strike } from '../combat.js';
import { emit, type StepContext } from '../context.js';
import { moveAxis, oneWayBottom, probeGround } from '../player.js';
import { SPELL_SLOTS, type SpellDef } from '../spells.js';
import type { PlayerState } from '../state.js';
import { StatusId, giveStatus } from '../statuses.js';

/*
 * Slam: straight down until something is in the way, hitting everybody the
 * caster passes once, with a shockwave on landing. Nothing steers or stops
 * it, and until a moment after landing nothing hurts them. Its caster predicts it like any movement; whom it hits is
 * checked where the caster saw them, like projectiles.
 */

/** Cast behaviour (casting.ts). The first tick of movement is the next one. */
export function beginSlam(ctx: StepContext, p: PlayerState, slot: number, _spell: number, def: SpellDef): void {
  p.slamSlot = slot;
  p.slamTick = ctx.tick;
  p.slamHits = [];
  p.vx = 0;
  p.vy = def.speed;
  p.dashTicks = p.dropTicks = p.coyote = 0;
  p.levitating = p.jumped = 0;
  shield(ctx, p, def);
}

/** Renewed on every tick of the slam, so it outlasts the landing by as long as it is given for. */
function shield(ctx: StepContext, p: PlayerState, def: SpellDef): void {
  if (def.immuneTicks > 0) giveStatus(p, { status: StatusId.Immune, ticks: def.immuneTicks, power: 1 }, ctx.tick);
}

/** Runs after everybody else has moved, so that it doesn't matter who comes first. */
export function updateSlams(ctx: StepContext): void {
  for (const p of ctx.state.players) if (p.slamSlot >= 0) slam(ctx, p);
}

function slam(ctx: StepContext, p: PlayerState): void {
  const s = SPELL_SLOTS[p.slamSlot], def = s && ctx.spellOf(p, p[s.spell]);
  if (!def || ctx.tick - p.slamTick > def.lifetimeTicks) {
    p.slamSlot = -1;
    return;
  }
  shield(ctx, p, def);
  const from = p.y;
  p.vx = 0; // whatever has pushed them since
  p.vy = def.speed;
  const moved = moveAxis(ctx, p, 1, def.speed, oneWayBottom(ctx, p), -1);
  p.groundId = probeGround(ctx, p);
  p.grounded = p.groundId >= 0 ? 1 : 0;
  hitOnTheWay(ctx, p, def, from);
  if (moved === def.speed && !p.grounded) return;

  p.vy = 0;
  p.slamSlot = -1;
  if (p.grounded) emit(ctx, 'land', p.id);
  const { width, height } = ctx.cfg;
  splash(ctx, def, { owner: p.id, x: p.x + (width >> 1), y: p.y + height, rewind: rewindFor(ctx, p.castView) }, p.slamHits, false);
}

const at = { x: 0, y: 0 };

/** Everybody in the caster's way since they were at height `from`, and a little above. */
function hitOnTheWay(ctx: StepContext, p: PlayerState, def: SpellDef, from: number): void {
  const { width, height } = ctx.cfg, side = sideOf(ctx, p.id), rewind = rewindFor(ctx, p.castView);
  const x0 = p.x + ((width - def.size) >> 1);
  for (const victim of ctx.state.players) {
    if (!isTarget(victim, p.id, side) || p.slamHits.includes(victim.id)) continue;
    if (!isIn(ctx, victim, rewind, x0, from - def.tail, x0 + def.size, p.y + height)) continue;
    rewoundPosition(ctx, victim, rewind, at);
    p.slamHits = [...p.slamHits, victim.id];
    strike(ctx, victim, def, p.id, at.x - p.x, at.y - p.y);
  }
}
