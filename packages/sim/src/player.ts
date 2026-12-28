import type { RulesConfig } from './rules.js';
import { HISTORY_TICKS, type PlayerConfig } from './config.js';
import type { SimEvent } from './events.js';
import type { StatusGrant } from './statuses.js';
import { ONE, approach, clamp, idiv, isqrt, sign } from './fixed.js';
import type { Contact } from './geometry.js';
import { Button } from './input.js';
import type { CompiledMap } from './map.js';
import type { SpellDef } from './spells.js';
import type { PlayerState, SimState } from './state.js';
import { cosA, sinA } from './trig.js';
import { NO_ONE_WAY, type Collider } from './world.js';

export interface StepContext {
  readonly map: CompiledMap;
  readonly collider: Collider;
  /** What all players share: body size and the like. For one player's own stats, use statsOf. */
  readonly cfg: PlayerConfig;
  readonly statsOf: (p: Readonly<PlayerState>) => PlayerConfig;
  /** The statuses a player's upgrades put them under when somebody hurts them. */
  readonly whenHurt: (p: Readonly<PlayerState>) => readonly StatusGrant[];
  /** A spell as this player casts it, or as it is without upgrades if they are gone. Undefined if there is no such spell. */
  readonly spellOf: (p: Readonly<PlayerState> | undefined, spell: number) => SpellDef | undefined;
  readonly rules: RulesConfig;
  readonly events: SimEvent[];
  /** Tick being produced by the current step. */
  tick: number;
  /** The state being stepped (replaced on restore). */
  state: SimState;
}

export function emit(
  ctx: StepContext, type: SimEvent['type'], player: number, other = -1, value = 0, x = 0, y = 0,
): void {
  ctx.events.push({ tick: ctx.tick, type, player, other, value, x, y });
}

/** Horizontal increment used when stepping up slopes and ledges. */
const CLIMB_STEP = 512;

const scratch: number[] = [];
const contact: Contact = { nx: 0, ny: 0, depth: 0 };

/**
 * Largest single-axis move that can never skip an obstacle. Any convex solid
 * blocks a box over a stretch at least as long as the box itself, so moves
 * shorter than that find the first contact by binary search.
 */
function maxStep(cfg: PlayerConfig): number {
  return Math.min(cfg.width, cfg.height) - 1;
}

function overlapsAt(
  ctx: StepContext, p: PlayerState, dx: number, dy: number, oneWayBottom: number, ignore: number,
): boolean {
  const x0 = p.x + dx, y0 = p.y + dy;
  return ctx.collider.firstOverlap(x0, y0, x0 + ctx.cfg.width, y0 + ctx.cfg.height, oneWayBottom, ignore) >= 0;
}

/** Furthest distance (same sign, |result| <= |d| <= maxStep) the box can travel along one axis. */
function sweep(
  ctx: StepContext, p: PlayerState, axis: 0 | 1, d: number, oneWayBottom: number, ignore: number,
): number {
  const s = d < 0 ? -1 : 1;
  if (!overlapsAt(ctx, p, axis === 0 ? d : 0, axis === 1 ? d : 0, oneWayBottom, ignore)) return d;
  let lo = 0, hi = d * s;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (overlapsAt(ctx, p, axis === 0 ? mid * s : 0, axis === 1 ? mid * s : 0, oneWayBottom, ignore)) hi = mid;
    else lo = mid;
  }
  return lo * s;
}

/** Moves along one axis until blocked. Returns the distance actually moved. */
export function moveAxis(
  ctx: StepContext, p: PlayerState, axis: 0 | 1, d: number, oneWayBottom: number, ignore: number,
): number {
  const max = maxStep(ctx.cfg);
  let moved = 0;
  while (moved !== d) {
    const step = clamp(d - moved, -max, max);
    const m = sweep(ctx, p, axis, step, oneWayBottom, ignore);
    if (axis === 0) p.x += m;
    else p.y += m;
    moved += m;
    if (m !== step) break;
  }
  return moved;
}

/** Ground movement: like moveAxis on x, but steps up walkable slopes and small ledges. */
function moveXGrounded(ctx: StepContext, p: PlayerState, d: number): number {
  const max = maxStep(ctx.cfg);
  let moved = 0;
  while (moved !== d) {
    const step = clamp(d - moved, -max, max);
    const m = sweep(ctx, p, 0, step, NO_ONE_WAY, -1);
    p.x += m;
    moved += m;
    if (m === step) continue;
    const inc = clamp(d - moved, -CLIMB_STEP, CLIMB_STEP);
    const lift = climbLift(ctx, p, inc);
    if (lift < 0) break;
    p.x += inc;
    p.y -= lift;
    moved += inc;
  }
  return moved;
}

/**
 * Smallest lift that frees the box after moving `inc` sideways, or -1 if
 * the obstacle is steeper than maxSlopePct. Both ends of the L-shaped path
 * are checked; the lift is shorter than the box so nothing in between can
 * be skipped.
 */
function climbLift(ctx: StepContext, p: PlayerState, inc: number): number {
  const maxLift = idiv(Math.abs(inc) * ctx.cfg.maxSlopePct, 100) + 1;
  if (overlapsAt(ctx, p, 0, -maxLift, NO_ONE_WAY, -1)) return -1;
  if (overlapsAt(ctx, p, inc, -maxLift, NO_ONE_WAY, -1)) return -1;
  let lo = 0, hi = maxLift; // lo blocked, hi free
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (overlapsAt(ctx, p, inc, -mid, NO_ONE_WAY, -1)) lo = mid;
    else hi = mid;
  }
  return hi;
}

function oneWayBottom(ctx: StepContext, p: PlayerState): number {
  return p.dropTicks > 0 ? NO_ONE_WAY : p.y + ctx.cfg.height;
}

/** Walkable solid directly beneath the player (lowest index), or -1. */
export function probeGround(ctx: StepContext, p: PlayerState): number {
  const { width, height, walkableNormalY } = ctx.cfg;
  const x1 = p.x + width, y1 = p.y + height;
  ctx.collider.allOverlaps(p.x, p.y + 1, x1, y1 + 1, oneWayBottom(ctx, p), -1, scratch);
  for (let k = 0; k < scratch.length; k++) {
    const i = scratch[k]!;
    if (!ctx.collider.sweptContact(i, p.x, p.y, x1, y1, 0, 1, contact)) continue;
    if (-contact.ny >= walkableNormalY) return i;
  }
  return -1;
}

/** Keeps the player glued to the ground when walking down slopes and small steps. */
function snapDown(ctx: StepContext, p: PlayerState, movedX: number): void {
  const owb = oneWayBottom(ctx, p);
  if (overlapsAt(ctx, p, 0, 1, owb, -1)) return;
  const dist = idiv(Math.abs(movedX) * ctx.cfg.maxSlopePct, 100) + 2;
  if (!overlapsAt(ctx, p, 0, dist, owb, -1)) return;
  const y = p.y;
  moveAxis(ctx, p, 1, dist, owb, -1);
  if (probeGround(ctx, p) < 0) p.y = y; // only snap onto walkable ground
}

/**
 * Removes the velocity component going into whatever blocked a move along
 * (dx, dy). Uses the most opposing contact when several solids touch.
 */
function slideVelocity(ctx: StepContext, p: PlayerState, dx: number, dy: number, owb: number): void {
  const { width, height } = ctx.cfg;
  const x1 = p.x + width, y1 = p.y + height;
  ctx.collider.allOverlaps(p.x + dx, p.y + dy, x1 + dx, y1 + dy, owb, -1, scratch);
  let bestDot = 0, bnx = 0, bny = 0;
  for (let k = 0; k < scratch.length; k++) {
    if (!ctx.collider.sweptContact(scratch[k]!, p.x, p.y, x1, y1, dx, dy, contact)) continue;
    const dot = p.vx * contact.nx + p.vy * contact.ny;
    if (dot < bestDot) {
      bestDot = dot;
      bnx = contact.nx;
      bny = contact.ny;
    }
  }
  if (bestDot >= 0) return;
  const into = idiv(bestDot, ONE);
  p.vx -= idiv(into * bnx, ONE);
  p.vy -= idiv(into * bny, ONE);
}

/** Pushes the player out of solids it somehow ended up inside. Should be a no-op in normal play. */
function unstick(ctx: StepContext, p: PlayerState): void {
  const { width, height } = ctx.cfg;
  for (let iter = 0; iter < 4; iter++) {
    const i = ctx.collider.firstOverlap(p.x, p.y, p.x + width, p.y + height, NO_ONE_WAY, -1);
    if (i < 0) return;
    ctx.collider.contact(i, p.x, p.y, p.x + width, p.y + height, contact);
    const dist = idiv(contact.depth, ONE) + 1;
    p.x += idiv(contact.nx * dist, ONE) + sign(contact.nx);
    p.y += idiv(contact.ny * dist, ONE) + sign(contact.ny);
  }
}

/** Teleports a player (spawning), clearing motion and the lag-compensation history. */
export function placePlayer(_ctx: StepContext, p: PlayerState, x: number, y: number): void {
  p.x = x;
  p.y = y;
  p.vx = 0;
  p.vy = 0;
  p.dashTicks = 0;
  p.levitating = 0;
  p.jumped = 0;
  p.grounded = 0;
  p.groundId = -1;
  for (let i = 0; i < HISTORY_TICKS; i++) {
    p.hx[i] = x;
    p.hy[i] = y;
  }
}

export function spendMana(cfg: PlayerConfig, p: PlayerState, amount: number): void {
  if (amount <= 0) return; // free: doesn't hold up regeneration either
  p.mana -= amount;
  p.manaDelay = cfg.manaRegenDelayTicks;
}

/** cos 45°, Q16. */
const DIAG = 46341;

/**
 * Steers a dash toward the held direction (at least one of dirX/dirY nonzero).
 * It swings around at dashTurn without losing speed, except for a straight
 * reversal, which brakes and comes back along the same line. Speed above
 * dashSpeed (from knockback) is kept; speed below it (from a wall) is regained.
 */
function steerDash(cfg: PlayerConfig, p: PlayerState, dirX: number, dirY: number, grounded: boolean): void {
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

export function updatePlayer(ctx: StepContext, p: PlayerState): void {
  const cfg = ctx.statsOf(p);
  const b = p.buttons;
  const pressed = b & ~p.prevButtons;
  p.prevButtons = b;

  unstick(ctx, p);

  const wasLevitating = p.levitating !== 0;

  if (p.dashCooldown > 0) p.dashCooldown--;
  if (p.dropTicks > 0) p.dropTicks--;
  if (p.manaDelay > 0) p.manaDelay--;
  else p.mana = Math.min(cfg.maxMana, p.mana + cfg.manaRegenPerTick);

  const wasGrounded = p.grounded !== 0;
  p.groundId = probeGround(ctx, p);
  let grounded = p.groundId >= 0;

  p.coyote = grounded ? cfg.coyoteTicks : Math.max(0, p.coyote - 1);
  p.jumpBuffer = pressed & Button.Jump ? cfg.jumpBufferTicks : Math.max(0, p.jumpBuffer - 1);

  const dirX = (b & Button.Right ? 1 : 0) - (b & Button.Left ? 1 : 0);
  const dirY = (b & Button.Down ? 1 : 0) - (b & Button.Up ? 1 : 0);
  if (dirX !== 0) p.facing = dirX;

  // Dash: a burst to dashSpeed in the held 8-way direction, gravity-free for
  // dashTicks ticks. Holding another direction bends its path (steerDash);
  // with nothing held it keeps going the way it was. Half of its
  // extra sideways speed carries on afterwards (dashCarryPct). On the ground, holding Down can't dash into the floor.
  const dashY = grounded && dirY > 0 ? 0 : dirY;
  if (p.dashTicks > 0) {
    p.dashTicks--;
    if (p.dashTicks === 0) {
      const most = cfg.maxRunSpeed + idiv(Math.max(0, cfg.dashSpeed - cfg.maxRunSpeed) * cfg.dashCarryPct, 100);
      p.vx = clamp(p.vx, -most, most);
    } else if (dirX !== 0 || dashY !== 0) {
      steerDash(cfg, p, dirX, dashY, grounded);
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
  const dashing = p.dashTicks > 0;
  if (dashing) p.levitating = 0;
  if (grounded && p.vy < 0) grounded = false;

  if (!dashing) {
    const target = dirX * cfg.maxRunSpeed;
    // Faster than running (dash, knockback) and holding that way: coast down
    // to run speed, never braking harder than letting go would. Levitating
    // makes it last, already on the way up when Jump is held for it: a launch
    // rises too fast for levitation to take over until most of it is gone.
    const coasting = dirX === 0 || p.vx * dirX > cfg.maxRunSpeed;
    const rising = cfg.jumpHoldLevitates !== 0 && (b & Button.Jump) !== 0 && p.mana >= cfg.levitateDrainPerTick;
    const accel = grounded
      ? (coasting ? cfg.groundDecel : cfg.groundAccel)
      : (coasting ? ((wasLevitating || rising) && dirX !== 0 ? cfg.levitateDrag : cfg.airDecel) : cfg.airAccel);
    p.vx = approach(p.vx, target, accel);

    if (p.jumpBuffer > 0) {
      if (grounded && dirY > 0 && ctx.collider.solids[p.groundId]!.oneWay) {
        p.dropTicks = cfg.dropThroughTicks;
        p.jumpBuffer = 0;
        grounded = false;
        emit(ctx, 'dropThrough', p.id);
      } else if (p.coyote > 0) {
        p.vy = -cfg.jumpSpeed;
        p.jumped = 1;
        p.jumpBuffer = 0;
        p.coyote = 0;
        grounded = false;
        emit(ctx, 'jump', p.id);
      }
    }

    // Levitation pushes toward its own rise speed but hardly brakes a faster
    // one, so a jump or dash flows into it. Hold-jump levitation takes over
    // while the jump still has some speed left, and then keeps going until
    // released, landed or out of mana.
    const wantLevitate =
      (b & Button.Levitate) !== 0 ||
      (cfg.jumpHoldLevitates !== 0 && (b & Button.Jump) !== 0 && (p.levitating !== 0 || p.vy >= cfg.jumpHoldFromVy));
    p.levitating = !grounded && wantLevitate && p.mana >= cfg.levitateDrainPerTick ? 1 : 0;

    if (grounded) {
      p.vy = 0;
    } else if (p.levitating !== 0) {
      p.vy = approach(p.vy, cfg.levitateTargetVy, p.vy < cfg.levitateTargetVy ? cfg.levitateRiseDrag : cfg.levitateAccel);
      spendMana(cfg, p, cfg.levitateDrainPerTick);
    } else {
      // Variable jump height: releasing Jump cuts a jump's rise short, but not a launch from knockback.
      const g = p.jumped && p.vy < 0 && !(b & Button.Jump) ? cfg.gravity * cfg.jumpReleaseGravityMul : cfg.gravity;
      // Already faster than the fall limit (downward dash): ease back to it.
      p.vy = p.vy > cfg.maxFallSpeed
        ? approach(p.vy, cfg.maxFallSpeed, cfg.airDecel)
        : Math.min(p.vy + g, cfg.maxFallSpeed);
    }
  }

  if (p.vx !== 0) {
    const want = p.vx;
    const moved = grounded ? moveXGrounded(ctx, p, want) : moveAxis(ctx, p, 0, want, NO_ONE_WAY, -1);
    if (moved !== want) {
      if (grounded) p.vx = 0;
      else slideVelocity(ctx, p, sign(want), 0, NO_ONE_WAY);
    }
    if (grounded && p.vy === 0) snapDown(ctx, p, moved);
  }

  if (p.vy !== 0) {
    const want = p.vy;
    const owb = want > 0 ? oneWayBottom(ctx, p) : NO_ONE_WAY;
    const moved = moveAxis(ctx, p, 1, want, owb, -1);
    if (moved !== want) {
      if (want > 0 && probeGround(ctx, p) >= 0) p.vy = 0;
      else slideVelocity(ctx, p, 0, sign(want), owb);
    }
  }

  p.groundId = probeGround(ctx, p);
  p.grounded = p.groundId >= 0 ? 1 : 0;
  if (p.grounded || p.vy >= 0 || p.dashTicks > 0 || p.levitating) p.jumped = 0;
  if (p.grounded && !wasGrounded) emit(ctx, 'land', p.id);
}
