import { isAlive, rewindFor } from './combat.js';
import { endChannel } from './fields.js';
import { SUBPX, idiv, isqrt } from './fixed.js';
import { emit, spendMana, type StepContext } from './context.js';
import { SPELL_SLOTS, type SpellDef } from './spells.js';
import type { PlayerState, StrokeState } from './state.js';

/*
 * Drawn spells. Holding the button traces the pointer; letting go casts the
 * spell: it is paid for, and its projectiles appear along the path one by
 * one, or all at once. Letting go before drawMinTicks, dying, or ending too close to
 * where it began calls it off for free.
 *
 * The path is recorded here from the players' inputs, so it is predicted for
 * the one drawing, checked by the server, and visible to everybody as it is
 * drawn.
 */

/** Ticks between the points kept. The path between them is straight. */
export const STROKE_SAMPLE_TICKS = 2;
/** A stroke stays for this long after its last projectile, so that clients see it was cast even if they miss a few snapshots. */
const LINGER_TICKS = 10;

/** Stable key for a stroke (rendering). */
export function strokeKey(k: Readonly<StrokeState>): string {
  return `${k.owner}:${k.startTick}`;
}

/** Starts drawing, unless this player is already doing so or hasn't let go of the button since. */
export function beginStroke(ctx: StepContext, p: PlayerState, slot: number): void {
  if (p.castLock & (1 << slot)) return;
  endChannel(ctx, p);
  p.castLock |= 1 << slot;
  ctx.state.strokes.push({ owner: p.id, startTick: ctx.tick, slot, spell: p[SPELL_SLOTS[slot]!.spell], castTick: -1, points: [] });
}

/** Draws and releases every stroke. Runs after casting. */
export function updateStrokes(ctx: StepContext): void {
  for (const p of ctx.state.players) {
    SPELL_SLOTS.forEach((s, slot) => {
      if (!(p.buttons & s.button)) p.castLock &= ~(1 << slot);
    });
  }
  if (ctx.state.strokes.length === 0) return;
  ctx.state.strokes = ctx.state.strokes.filter((k) => {
    const def = ctx.spellOf(ctx.state.players.find((p) => p.id === k.owner), k.spell);
    if (!def) return false;
    return k.castTick < 0 ? draw(ctx, k, def) : release(ctx, k, def);
  });
}

/** One tick of drawing. Returns false when it is called off. */
function draw(ctx: StepContext, k: StrokeState, def: SpellDef): boolean {
  const p = ctx.state.players.find((q) => q.id === k.owner), s = SPELL_SLOTS[k.slot];
  if (!p || !s || !isAlive(p)) return false;
  const age = ctx.tick - k.startTick;
  if (!(p.buttons & s.button)) return isCastable(k, age, def) && p.mana >= def.manaCost && cast(ctx, p, k, def);
  if (age > def.drawMaxTicks) return true;
  // The last point follows the pointer until it is time to keep it.
  if (age > 0 && age % STROKE_SAMPLE_TICKS !== 1) k.points.length -= 2;
  addPoint(ctx, p, k, def);
  return true;
}

/** Drawn for long enough, and its ends far enough apart, to be cast by letting go after `age` ticks. */
export function isCastable(k: Readonly<StrokeState>, age: number, def: SpellDef): boolean {
  return age >= def.drawMinTicks && strokeSpan(k.points) >= def.drawMinSpan;
}

function cast(ctx: StepContext, p: PlayerState, k: StrokeState, def: SpellDef): boolean {
  endChannel(ctx, p);
  spendMana(ctx.statsOf(p), p, def.manaCost);
  p[SPELL_SLOTS[k.slot]!.cooldown] = def.cooldownTicks;
  p.castAim = p.aim;
  k.castTick = ctx.tick;
  emit(ctx, 'cast', p.id, k.spell);
  return release(ctx, k, def); // the first may be due right away
}

/** Adds where p is pointing, brought within range. */
function addPoint(ctx: StepContext, p: Readonly<PlayerState>, k: StrokeState, def: SpellDef): void {
  const cx = p.x + (ctx.cfg.width >> 1), cy = p.y + (ctx.cfg.height >> 1);
  let dx = p.pointX * SUBPX - cx, dy = p.pointY * SUBPX - cy;
  const d = isqrt(dx * dx + dy * dy);
  if (d > def.range) {
    dx = idiv(dx * def.range, d);
    dy = idiv(dy * def.range, d);
  }
  k.points.push(cx + dx, cy + dy);
}

/** Ticks after the cast at which projectile i appears. */
export function dropDelay(def: SpellDef, i: number): number {
  return def.castTicks + idiv(i * def.drawSpreadTicks, def.drawCount);
}

/** Lets go of the projectiles that are due, if any. Returns false when it is over. */
function release(ctx: StepContext, k: StrokeState, def: SpellDef): boolean {
  const since = ctx.tick - k.castTick;
  for (let i = 0; i < def.drawCount; i++) {
    const due = dropDelay(def, i);
    if (due > since) return true;
    if (due < since) continue;
    const [x, y] = strokeDrops(k.points, def.drawCount)[i]!;
    const caster = ctx.state.players.find((p) => p.id === k.owner);
    ctx.state.projectiles.push({
      owner: k.owner, spawnTick: ctx.tick, slot: k.slot, shot: i, spell: k.spell, x, y, vx: 0, vy: 0, age: 0, charged: 0,
      rewind: rewindFor(ctx, caster?.viewDelay ?? 0), hits: [],
    });
  }
  return since < dropDelay(def, def.drawCount - 1) + LINGER_TICKS;
}

const segmentLength = (pts: readonly number[], i: number): number => {
  const dx = pts[i + 2]! - pts[i]!, dy = pts[i + 3]! - pts[i + 1]!;
  return isqrt(dx * dx + dy * dy);
};

/** How far apart the ends of a path are. */
export function strokeSpan(pts: readonly number[]): number {
  if (pts.length < 4) return 0;
  const dx = pts.at(-2)! - pts[0]!, dy = pts.at(-1)! - pts[1]!;
  return isqrt(dx * dx + dy * dy);
}

export function strokeLength(pts: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) sum += segmentLength(pts, i);
  return sum;
}

/** `count` points evenly spaced along a path, from its start to its end (units). */
export function strokeDrops(pts: readonly number[], count: number): [number, number][] {
  const total = strokeLength(pts), out: [number, number][] = [];
  let i = 0, walked = 0;
  for (let n = 0; n < count; n++) {
    const at = idiv(total * n, count - 1);
    while (i + 5 < pts.length && walked + segmentLength(pts, i) < at) {
      walked += segmentLength(pts, i);
      i += 2;
    }
    const len = segmentLength(pts, i), t = at - walked;
    out.push(len === 0
      ? [pts[i]!, pts[i + 1]!]
      : [pts[i]! + idiv((pts[i + 2]! - pts[i]!) * t, len), pts[i + 1]! + idiv((pts[i + 3]! - pts[i + 1]!) * t, len)]);
  }
  return out;
}
