import { HISTORY_TICKS, TerrainHit, type SpellDef } from './config.js';
import { ONE, clamp, idiv, isqrt } from './fixed.js';
import { CAST_BUTTONS } from './input.js';
import { emit, placePlayer, spendMana, type StepContext } from './player.js';
import { nextInt } from './rng.js';
import { COOLDOWN_FIELDS, type PlayerState, type ProjectileState } from './state.js';
import { cosA, sinA } from './trig.js';
import { NO_ONE_WAY } from './world.js';

/*
 * Spells, projectiles, damage, death and respawn. Runs after movement each
 * step: casting -> projectiles -> history. Everything is integer and in a
 * fixed order (players by id, projectiles by spawn order), so client
 * prediction, server and replays agree exactly.
 */

export function isAlive(p: Readonly<PlayerState>): boolean {
  return p.respawnTicks === 0;
}

/** Can be damaged or knocked back right now. */
function isVulnerable(p: Readonly<PlayerState>): boolean {
  return p.respawnTicks === 0 && p.spawnProtect === 0;
}

/** Death timer, respawn and spawn protection. Returns false while the player is dead (skip movement). */
export function updateLife(ctx: StepContext, p: PlayerState): boolean {
  if (p.spawnProtect > 0) p.spawnProtect--;
  if (p.respawnTicks === 0) return true;
  if (--p.respawnTicks > 0) return false;
  const spawns = ctx.map.spawns;
  const s = spawns[nextInt(ctx.state, spawns.length)]!;
  placePlayer(ctx, p, s.x, s.y);
  p.hp = ctx.cfg.maxHp;
  p.mana = ctx.cfg.maxMana;
  p.manaDelay = 0;
  p.spawnProtect = ctx.cfg.spawnProtectTicks;
  emit(ctx, 'respawn', p.id);
  return true;
}

export function applyDamage(ctx: StepContext, target: PlayerState, amount: number, attacker: number): void {
  if (amount <= 0 || !isVulnerable(target)) return;
  target.hp -= amount;
  target.lastHitBy = attacker;
  const { width, height } = ctx.cfg;
  emit(ctx, 'hit', target.id, attacker, amount, target.x + (width >> 1), target.y + (height >> 1));
  if (target.hp <= 0) kill(ctx, target, attacker);
}

export function kill(ctx: StepContext, p: PlayerState, attacker: number): void {
  if (!isAlive(p)) return;
  p.hp = 0;
  p.respawnTicks = Math.max(1, ctx.cfg.respawnTicks);
  p.deaths++;
  p.vx = p.vy = 0;
  p.dashTicks = 0;
  p.levitating = 0;
  p.castSlot = -1;
  p.grounded = 0;
  p.groundId = -1;
  if (attacker >= 0 && attacker !== p.id) {
    const killer = ctx.state.players.find((q) => q.id === attacker);
    if (killer) killer.kills++;
  }
  emit(ctx, 'death', p.id, attacker);
}

function knockback(p: PlayerState, dx: number, dy: number, strength: number): void {
  if (strength <= 0 || !isVulnerable(p)) return;
  const len = isqrt(dx * dx + dy * dy);
  if (len === 0) {
    p.vy -= strength; // straight up when exactly centred
  } else {
    p.vx += idiv(dx * strength, len);
    p.vy += idiv(dy * strength, len);
  }
  p.jumped = 0; // a launch, not a jump: releasing Jump must not cut it short
  if (p.vy < 0) {
    p.grounded = 0;
    p.coyote = 0;
  }
}

/** Cooldowns, wind-ups and starting new casts. */
export function updateCasting(ctx: StepContext, p: PlayerState): void {
  if (!isAlive(p)) return;
  for (const f of COOLDOWN_FIELDS) if (p[f] > 0) p[f]--;
  if (p.castSlot >= 0) {
    if (--p.castTicks <= 0) {
      spawnProjectile(ctx, p, p.castSlot);
      p.castSlot = -1;
    }
    return;
  }
  const slots = Math.min(ctx.spells.length, COOLDOWN_FIELDS.length);
  for (let slot = 0; slot < slots; slot++) {
    const def = ctx.spells[slot]!;
    const cd = COOLDOWN_FIELDS[slot]!;
    if (!(p.buttons & CAST_BUTTONS[slot]!) || p[cd] > 0 || p.mana < def.manaCost) continue;
    spendMana(ctx.cfg, p, def.manaCost);
    p[cd] = def.cooldownTicks;
    p.castAim = p.aim;
    p.castView = p.viewDelay;
    emit(ctx, 'cast', p.id, slot);
    if (def.castTicks > 0) {
      p.castSlot = slot;
      p.castTicks = def.castTicks;
    } else {
      spawnProjectile(ctx, p, slot);
    }
    return; // one cast per tick
  }
}

/** Faster when moving the way you aim, slower when moving away from it, within minSpeedPct..maxSpeedPct. */
function launchSpeed(def: SpellDef, p: Readonly<PlayerState>): number {
  const along = idiv(p.vx * cosA(p.castAim) + p.vy * sinA(p.castAim), ONE);
  return clamp(
    def.speed + idiv(along * def.inheritVelocityPct, 100),
    idiv(def.speed * def.minSpeedPct, 100),
    idiv(def.speed * def.maxSpeedPct, 100),
  );
}

function spawnProjectile(ctx: StepContext, p: PlayerState, slot: number): void {
  const def = ctx.spells[slot];
  if (!def) return;
  const { width, height, rewindPct, maxRewindTicks } = ctx.cfg;
  const speed = launchSpeed(def, p);
  ctx.state.projectiles.push({
    owner: p.id,
    spawnTick: ctx.tick,
    slot,
    spell: slot,
    // From shoulder height, so level shots clear the ground for a while.
    x: p.x + (width >> 1),
    y: p.y + idiv(height, 3),
    vx: idiv(speed * cosA(p.castAim), ONE),
    vy: idiv(speed * sinA(p.castAim), ONE),
    age: 0,
    rewind: Math.min(idiv(p.castView * rewindPct, 100), maxRewindTicks),
  });
}

/** Moves every projectile; removes the ones that hit something or expired. */
export function updateProjectiles(ctx: StepContext): void {
  const list = ctx.state.projectiles;
  let kept = 0;
  for (let i = 0; i < list.length; i++) {
    const q = list[i]!;
    if (stepProjectile(ctx, q)) list[kept++] = q;
  }
  list.length = kept;
}

const SEGMENT = 256;

function stepProjectile(ctx: StepContext, q: ProjectileState): boolean {
  const def = ctx.spells[q.spell];
  if (!def || ++q.age > def.lifetimeTicks) return false;
  q.vy += def.gravity;
  const half = def.size >> 1;
  // Sub-steps shorter than the hitbox, so nothing thin is skipped.
  const maxStep = Math.max(1, def.size - 1);
  const dist = Math.max(Math.abs(q.vx), Math.abs(q.vy));
  const n = Math.max(1, idiv(dist + maxStep - 1, maxStep));
  const sx = q.x, sy = q.y;
  let fx = sx, fy = sy; // last free position
  for (let k = 1; k <= n; k++) {
    const nx = sx + idiv(q.vx * k, n), ny = sy + idiv(q.vy * k, n);
    const victim = playerAt(ctx, q, nx, ny, half, def.size);
    if (victim) {
      q.x = nx;
      q.y = ny;
      directHit(ctx, q, def, victim);
      return false;
    }
    if (terrainAt(ctx, nx, ny, half, def.size)) {
      // Find the contact point between the last free position and this one.
      let lo = 0, hi = SEGMENT;
      while (hi - lo > 1) {
        const mid = (lo + hi) >>> 1;
        const mx = fx + idiv((nx - fx) * mid, SEGMENT), my = fy + idiv((ny - fy) * mid, SEGMENT);
        if (terrainAt(ctx, mx, my, half, def.size)) hi = mid;
        else lo = mid;
      }
      q.x = fx + idiv((nx - fx) * lo, SEGMENT);
      q.y = fy + idiv((ny - fy) * lo, SEGMENT);
      if (def.onTerrain === TerrainHit.Explode) explode(ctx, q, def);
      return false;
    }
    fx = nx;
    fy = ny;
  }
  q.x = fx;
  q.y = fy;
  return true;
}

/** Projectiles fly through one-way platforms. */
function terrainAt(ctx: StepContext, x: number, y: number, half: number, size: number): boolean {
  return ctx.collider.firstOverlap(x - half, y - half, x - half + size, y - half + size, NO_ONE_WAY, -1) >= 0;
}

const box = { x: 0, y: 0 };

/** Where target p was `rewind` ticks ago (its current position when rewind is 0). */
function rewoundPosition(ctx: StepContext, p: Readonly<PlayerState>, rewind: number, out: { x: number; y: number }): void {
  if (rewind <= 0) {
    out.x = p.x;
    out.y = p.y;
    return;
  }
  // History holds ticks up to ctx.tick - 1; maxRewindTicks < HISTORY_TICKS keeps this in range.
  const i = (((ctx.tick - rewind) % HISTORY_TICKS) + HISTORY_TICKS) % HISTORY_TICKS;
  out.x = p.hx[i]!;
  out.y = p.hy[i]!;
}

/** Lowest-id vulnerable player (not the owner) overlapping the projectile, rewound for lag compensation. */
function playerAt(ctx: StepContext, q: ProjectileState, x: number, y: number, half: number, size: number): PlayerState | null {
  const { width, height } = ctx.cfg;
  const x0 = x - half, y0 = y - half, x1 = x0 + size, y1 = y0 + size;
  for (const p of ctx.state.players) {
    if (p.id === q.owner || !isVulnerable(p)) continue;
    rewoundPosition(ctx, p, q.rewind, box);
    if (x0 < box.x + width && box.x < x1 && y0 < box.y + height && box.y < y1) return p;
  }
  return null;
}

function directHit(ctx: StepContext, q: ProjectileState, def: SpellDef, victim: PlayerState): void {
  knockback(victim, q.vx, q.vy, def.directKnockback);
  applyDamage(ctx, victim, def.directDamage, q.owner);
}

/**
 * Splash: damage and knockback fall off linearly from the impact point to
 * splashRadius, measured to the nearest point of each player's box. The
 * caster gets the knockback (fireball jumps) but never the damage.
 */
function explode(ctx: StepContext, q: ProjectileState, def: SpellDef): void {
  emit(ctx, 'explode', q.owner, q.slot, 0, q.x, q.y);
  const R = def.splashRadius;
  if (R <= 0) return;
  const { width, height } = ctx.cfg;
  for (const p of ctx.state.players) {
    if (!isVulnerable(p)) continue;
    const own = p.id === q.owner;
    rewoundPosition(ctx, p, own ? 0 : q.rewind, box);
    const dx = Math.max(box.x - q.x, 0, q.x - (box.x + width));
    const dy = Math.max(box.y - q.y, 0, q.y - (box.y + height));
    const d = isqrt(dx * dx + dy * dy);
    if (d >= R) continue;
    const falloff = R - d;
    knockback(p, box.x + (width >> 1) - q.x, box.y + (height >> 1) - q.y, idiv(def.splashKnockback * falloff, R));
    if (!own) applyDamage(ctx, p, idiv(def.splashDamage * falloff, R), q.owner);
  }
}

/** Records this tick's positions for lag compensation. */
export function recordHistory(ctx: StepContext): void {
  const i = ctx.tick % HISTORY_TICKS;
  for (const p of ctx.state.players) {
    p.hx[i] = p.x;
    p.hy[i] = p.y;
  }
}
