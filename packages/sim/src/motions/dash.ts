import type { PlayerConfig } from '../config.js';
import { emit, spendMana, type StepContext } from '../context.js';
import { ONE, approach, clamp, idiv, isqrt } from '../fixed.js';
import { Button } from '../input.js';
import type { PlayerState } from '../state.js';
import { cosA, sinA } from '../trig.js';

/** cos 45°, Q16. */
const DIAG = 46341;

/** What the player holds, and whether they stand on something. */
export interface MotionInput {
  /** Buttons that went down this tick. */
  readonly pressed: number;
  /** -1, 0 or 1; down is positive. */
  readonly dirX: number;
  readonly dirY: number;
  readonly grounded: boolean;
}

/**
 * Dash: a burst to dashSpeed in the held 8-way direction, gravity-free for
 * dashTicks ticks. Holding another direction bends its path (steer); with
 * nothing held it keeps going the way it was. Part of its extra sideways
 * speed carries on afterwards (dashCarryPct). On the ground, holding Down
 * can't dash into the floor.
 * @returns whether the player is dashing
 */
export function updateDash(ctx: StepContext, cfg: PlayerConfig, p: PlayerState, { pressed, dirX, dirY, grounded }: MotionInput): boolean {
  const dashY = grounded && dirY > 0 ? 0 : dirY;
  if (p.dashTicks > 0) {
    p.dashTicks--;
    if (p.dashTicks === 0) {
      const most = cfg.maxRunSpeed + idiv(Math.max(0, cfg.dashSpeed - cfg.maxRunSpeed) * cfg.dashCarryPct, 100);
      p.vx = clamp(p.vx, -most, most);
    } else if (dirX !== 0 || dashY !== 0) {
      steer(cfg, p, dirX, dashY, grounded);
    }
  } else if (pressed & Button.Dash && p.dashCooldown === 0 && p.mana >= cfg.dashManaCost) {
    const dx = dirX === 0 && dashY === 0 ? p.facing : dirX;
    const speed = dx !== 0 && dashY !== 0 ? idiv(cfg.dashSpeed * DIAG, ONE) : cfg.dashSpeed;
    p.vx = dx * speed;
    p.vy = dashY * speed;
    p.dashTicks = cfg.dashTicks;
    p.dashCooldown = cfg.dashCooldownTicks;
    spendMana(cfg, p, cfg.dashManaCost);
    emit(ctx, 'dash', p.id);
  }
  return p.dashTicks > 0;
}

/**
 * Steers a dash toward the held direction (at least one of dirX/dirY nonzero).
 * It swings around at dashTurn without losing speed, except for a straight
 * reversal, which brakes and comes back along the same line. Speed above
 * dashSpeed (from knockback) is kept; speed below it (from a wall) is regained.
 */
function steer(cfg: PlayerConfig, p: PlayerState, dirX: number, dirY: number, grounded: boolean): void {
  const { dashSpeed } = cfg;
  const accel = grounded ? cfg.dashAccel : cfg.dashAirAccel;
  const unit = dirX !== 0 && dirY !== 0 ? DIAG : ONE;
  const tx = dirX * unit, ty = dirY * unit;
  const along = idiv(p.vx * tx + p.vy * ty, ONE);
  const across = idiv(p.vy * tx - p.vx * ty, ONE); // > 0: velocity is clockwise of the target
  const cur = isqrt(p.vx * p.vx + p.vy * p.vy);
  const speed = Math.max(cur, Math.min(cur + accel, dashSpeed));

  if (along < 0 && Math.abs(across) * 4 <= -along) {
    const fwd = approach(along, dashSpeed, accel), side = approach(across, 0, accel);
    p.vx = idiv(fwd * tx - side * ty, ONE);
    p.vy = idiv(fwd * ty + side * tx, ONE);
  } else if (cur === 0 || (along > 0 && Math.abs(across) * ONE <= cur * sinA(cfg.dashTurn))) {
    p.vx = idiv(tx * speed, ONE);
    p.vy = idiv(ty * speed, ONE);
  } else {
    const c = cosA(cfg.dashTurn), s = across > 0 ? -sinA(cfg.dashTurn) : sinA(cfg.dashTurn);
    const { vx, vy } = p;
    p.vx = idiv((vx * c - vy * s) * speed, ONE * cur);
    p.vy = idiv((vx * s + vy * c) * speed, ONE * cur);
  }
}
