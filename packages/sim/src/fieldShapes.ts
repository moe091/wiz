import type { StepContext } from './context.js';
import { ONE, SUBPX, approach, idiv, isqrt, px } from './fixed.js';
import { convexShape, type ConvexShape } from './geometry.js';
import { AIM_STEPS } from './input.js';
import { SpellKind, TURN_STEPS, type ChannelKind, type SpellDef } from './spells.js';
import type { FieldState, PlayerState } from './state.js';
import { cosA, sinA } from './trig.js';
import { NO_ONE_WAY } from './world.js';

/** What sets one kind of field apart from another. The rest, such as when it hurts and when it ends, is the same for all (fields.ts). */
export interface FieldShape {
  /** Where a new one is and which way it points. */
  place(ctx: StepContext, p: Readonly<PlayerState>, f: FieldState, def: SpellDef): void;
  /** Every tick after that, once its caster has moved. */
  follow?(ctx: StepContext, p: Readonly<PlayerState>, f: FieldState, def: SpellDef): void;
  /** What it covers, relative to (x, y). */
  outline(f: Readonly<FieldState>, def: SpellDef, age: number): ConvexShape;
}

/** How far a field reaches at this age (units). It takes growTicks to fill. */
export const fieldReach = (f: Pick<FieldState, 'length'>, def: SpellDef, age: number): number =>
  Math.min(f.length, idiv(def.fieldLength * Math.min(age, def.growTicks), def.growTicks));

/**
 * Opens where the pointer was, away from the caster, and stays there. Its tip
 * can't be behind a wall, but it reaches through them itself, like a blast.
 */
const CONE: FieldShape = {
  place(ctx, p, f, def) {
    const cx = p.x + (ctx.cfg.width >> 1), cy = p.y + (ctx.cfg.height >> 1);
    const pointer = p.pointX !== 0 || p.pointY !== 0; // without one: along the aim, half as far as it could be
    const dx = p.pointX * SUBPX - cx, dy = p.pointY * SUBPX - cy, d = pointer ? isqrt(dx * dx + dy * dy) : 0;
    f.dirX = d > 0 ? idiv(dx * ONE, d) : cosA(p.castAim);
    f.dirY = d > 0 ? idiv(dy * ONE, d) : sinA(p.castAim);
    const far = freeDistance(ctx, cx, cy, f.dirX, f.dirY, pointer ? Math.min(d, def.range) : def.range >> 1, def.terrainSize);
    f.x = cx + idiv(f.dirX * far, ONE);
    f.y = cy + idiv(f.dirY * far, ONE);
  },
  outline(f, def, age) {
    const reach = fieldReach(f, def, age), half = idiv(def.fieldWidth * reach, def.fieldLength * 2);
    const x = idiv(f.dirX * reach, ONE), y = idiv(f.dirY * reach, ONE), sx = idiv(-f.dirY * half, ONE), sy = idiv(f.dirX * half, ONE);
    return convexShape([0, 0, x + sx, y + sy, x - sx, y - sy]);
  },
};

const HALF_TURN = (AIM_STEPS >> 1) * TURN_STEPS, FULL_TURN = 2 * HALF_TURN;
const wrap = (angle: number): number => ((angle % FULL_TURN) + FULL_TURN) % FULL_TURN;

/**
 * Goes from the caster to the next wall. It turns after their aim with some
 * weight: a top speed, and time to get there and to stop. That is how it is
 * meant to feel, and it keeps it from being anywhere else than others see it,
 * who hear of the aim late.
 */
const BEAM: FieldShape = {
  place(ctx, p, f, def) {
    f.angle = p.castAim * TURN_STEPS;
    point(ctx, p, f, def);
  },
  follow(ctx, p, f, def) {
    const left = wrap(p.aim * TURN_STEPS - f.angle + HALF_TURN) - HALF_TURN; // the short way round
    const gap = Math.abs(left), a = def.turnAccel;
    // The fastest from which it still stops in time: v + (v - a) + (v - 2a) + ... <= gap.
    const fast = Math.min(def.turnSpeed, Math.max(Math.min(gap, a), (isqrt(a * a + 8 * a * gap) - a) >> 1));
    f.turn = approach(f.turn, left < 0 ? -fast : fast, a);
    f.angle = wrap(f.angle + f.turn);
    point(ctx, p, f, def);
  },
  outline(f, def, age) {
    // Never quite nothing, even right at a wall: it has to be a shape.
    const reach = Math.max(px(1), fieldReach(f, def, age)), half = def.fieldWidth >> 1;
    const x = idiv(f.dirX * reach, ONE), y = idiv(f.dirY * reach, ONE), sx = idiv(-f.dirY * half, ONE), sy = idiv(f.dirX * half, ONE);
    return convexShape([sx, sy, x + sx, y + sy, x - sx, y - sy, -sx, -sy]);
  },
};

/** From where the caster's shots leave, along its angle, up to a wall. */
function point(ctx: StepContext, p: Readonly<PlayerState>, f: FieldState, def: SpellDef): void {
  const at = idiv(f.angle, TURN_STEPS), part = f.angle - at * TURN_STEPS;
  const between = (a: number, b: number): number => a + idiv((b - a) * part, TURN_STEPS);
  f.dirX = between(cosA(at), cosA(at + 1));
  f.dirY = between(sinA(at), sinA(at + 1));
  f.x = p.x + (ctx.cfg.width >> 1);
  f.y = p.y + idiv(ctx.cfg.height, 3);
  f.length = freeDistance(ctx, f.x, f.y, f.dirX, f.dirY, def.fieldLength, def.terrainSize);
}

export const FIELD_SHAPES: Readonly<Record<ChannelKind, FieldShape>> = { [SpellKind.Channel]: CONE, [SpellKind.Beam]: BEAM };

/** Stretches without any terrain near them are skipped in pieces of this size. */
const STRIDE = px(64);

/** How far a square of this size gets from (x, y) in a direction (Q16) before terrain is in the way, up to `most`. Ledges don't count. */
function freeDistance(ctx: StepContext, x: number, y: number, dirX: number, dirY: number, most: number, size: number): number {
  const half = size >> 1;
  /** Whether there is terrain in the box around the square on its way from a to b. */
  const blocked = (a: number, b: number): boolean => {
    const ax = x + idiv(dirX * a, ONE), ay = y + idiv(dirY * a, ONE), bx = x + idiv(dirX * b, ONE), by = y + idiv(dirY * b, ONE);
    return ctx.collider.firstOverlap(Math.min(ax, bx) - half, Math.min(ay, by) - half, Math.max(ax, bx) + half, Math.max(ay, by) + half, NO_ONE_WAY, -1) >= 0;
  };
  for (let from = 0; from < most; from += STRIDE) {
    const to = Math.min(from + STRIDE, most);
    if (!blocked(from, to)) continue;
    for (let free = from; free < to;) {
      const next = Math.min(free + size, to);
      if (blocked(next, next)) {
        let lo = free, hi = next;
        while (hi - lo > 1) {
          const mid = (lo + hi) >>> 1;
          if (blocked(mid, mid)) hi = mid;
          else lo = mid;
        }
        return lo;
      }
      free = next;
    }
  }
  return most;
}
