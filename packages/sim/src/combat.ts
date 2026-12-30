import { HISTORY_TICKS } from './config.js';
import { SUBPX, idiv, isqrt, seconds } from './fixed.js';
import type { SpawnDef } from './map.js';
import { emit, type StepContext } from './context.js';
import { placePlayer } from './player.js';
import { nextInt } from './rng.js';
import { inArea } from './shrines.js';
import { SPELL_SLOTS, TerrainHit, asReleased, type SpellDef } from './spells.js';
import { MAX_STATUS_POWER, StatusId, UNTIL_USED, endStatus, giveStatus, statusOf } from './statuses.js';
import { HP_FRACTIONS } from './upgrades.js';
import { NO_SIDE, isAlly, shotId, type PlayerState, type ProjectileState } from './state.js';
import { NO_ONE_WAY } from './world.js';

/*
 * Projectiles, damage, death and respawn. Runs after movement each step:
 * casting (casting.ts, strokes.ts) -> fields (fields.ts) -> projectiles -> history. Everything is integer and in a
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

/** Hits land and push, but do nothing else. */
const isImmune = (p: Readonly<PlayerState>): boolean => statusOf(p, StatusId.Immune) !== undefined;

/** Nobody respawns with an opponent closer than this, if it can be helped: about what fits on a screen. */
const SPAWN_CLEARANCE = 700 * SUBPX;

function spawnsNow({ map, state, cfg }: StepContext): readonly SpawnDef[] {
  const { shrine } = state, area = shrine?.opensIn === 0 ? map.shrines[shrine.area] : undefined;
  const outside = area ? map.spawns.filter((s) => !inArea(area, s.x, s.y, cfg)) : [];
  return outside.length > 0 ? outside : map.spawns;
}

/**
 * A random spawn with no opponent near, or else the one furthest from any,
 * never in the shrine being fought over.
 * Goes through them in order from a random start, so that an opponent the
 * client guessed slightly wrong rarely changes the outcome.
 */
function pickSpawn(ctx: StepContext, p: PlayerState): SpawnDef {
  const spawns = spawnsNow(ctx), start = nextInt(ctx.state, spawns.length);
  let best = spawns[start]!, most = -1;
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[(start + i) % spawns.length]!;
    let clear = SPAWN_CLEARANCE * 100;
    for (const o of ctx.state.players) {
      if (o.id !== p.id && isAlive(o) && !isAlly(p.side, o)) clear = Math.min(clear, Math.max(Math.abs(o.x - s.x), Math.abs(o.y - s.y)));
    }
    if (clear >= SPAWN_CLEARANCE) return s;
    if (clear > most) {
      most = clear;
      best = s;
    }
  }
  return best;
}

/** Adds to (or takes from) a living player's health, in HP_FRACTIONS of a point. Never above the maximum. */
function changeHp(ctx: StepContext, p: PlayerState, by: number): void {
  const all = Math.max(0, Math.min(ctx.statsOf(p).maxHp * HP_FRACTIONS, p.hp * HP_FRACTIONS + p.hpFrac + by));
  p.hp = idiv(all, HP_FRACTIONS);
  p.hpFrac = all - p.hp * HP_FRACTIONS;
}

/** Regeneration, death timer, respawn and spawn protection. Returns false while the player is dead (skip movement). */
export function updateLife(ctx: StepContext, p: PlayerState): boolean {
  if (p.spawnProtect > 0) p.spawnProtect--;
  const stats = ctx.statsOf(p);
  if (p.respawnTicks === 0) {
    if (stats.hpRegenPerTick > 0) changeHp(ctx, p, stats.hpRegenPerTick);
    return true;
  }
  if (--p.respawnTicks > 0) return false;
  const s = pickSpawn(ctx, p);
  placePlayer(ctx, p, s.x, s.y);
  p.hp = stats.maxHp;
  p.hpFrac = 0;
  p.mana = stats.maxMana;
  p.manaDelay = 0;
  p.spawnProtect = stats.spawnProtectTicks;
  emit(ctx, 'respawn', p.id);
  return true;
}

/** The one way to hurt somebody: bonuses, protection, lifesteal and what being hurt sets off are the same for all damage. */
export function applyDamage(ctx: StepContext, target: PlayerState, amount: number, attacker: number): void {
  if (amount <= 0 || !isVulnerable(target)) return;
  const { width, height } = ctx.cfg, x = target.x + (width >> 1), y = target.y + (height >> 1);
  if (isImmune(target)) {
    target.blockedTick = ctx.tick;
    target.blockedBy = attacker;
    emit(ctx, 'blocked', target.id, attacker, 0, x, y);
    return;
  }
  const before = target.hp;
  changeHp(ctx, target, -idiv(amount * ctx.statsOf(target).damageTakenPermille * HP_FRACTIONS, 1000));
  const dealt = before - target.hp; // whole points, and overkill doesn't count, in damage numbers or scores
  target.lastHitBy = attacker;
  const by = ctx.state.players.find((p) => p.id === attacker);
  if (by && by !== target && isAlive(by)) changeHp(ctx, by, idiv(dealt * ctx.statsOf(by).lifestealPct * HP_FRACTIONS, 100));
  emit(ctx, 'hit', target.id, attacker, dealt, x, y);
  if (target.hp <= 0) return kill(ctx, target, attacker);
  for (const grant of ctx.whenHurt(target)) giveStatus(target, grant, ctx.tick);
}

export function kill(ctx: StepContext, p: PlayerState, attacker: number): void {
  if (!isAlive(p)) return;
  p.hp = 0;
  p.hpFrac = 0;
  p.lastHitBy = attacker; // clients read the killer from it: nobody, when crushed
  const { lateRespawnTicks, lateAfterTicks } = ctx.rules;
  p.respawnTicks = Math.max(1, ctx.statsOf(p).respawnTicks + idiv(lateRespawnTicks * Math.min(ctx.tick, lateAfterTicks), lateAfterTicks));
  p.deaths++;
  p.vx = p.vy = 0;
  p.dashTicks = 0;
  p.slamSlot = -1;
  p.levitating = 0;
  p.castSlot = -1;
  p.statuses = [];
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

/** What the first parry of a cast earns: some of its cooldown back, and a charge. */
function rewardParry(ctx: StepContext, p: PlayerState, slot: number, def: SpellDef): void {
  const { cooldown } = SPELL_SLOTS[slot]!;
  if (def.parryCharges && isAlive(p)) giveStatus(p, { status: StatusId.Charged, ticks: UNTIL_USED, power: 1 }, ctx.tick);
  p[cooldown] = Math.max(0, p[cooldown] - idiv(def.cooldownTicks * def.parryRefundPct, 100));
}

/**
 * Projectiles touching an opponent's that parries are gone. Checked before
 * they move, so that one which is about to hit somebody behind a new slash
 * doesn't get there first.
 */
function parry(ctx: StepContext): void {
  const { players, projectiles } = ctx.state;
  const all = projectiles.map((q) => {
    const owner = players.find((p) => p.id === q.owner), def = asReleased(ctx.spellOf(owner, q.spell), q), half = (def?.size ?? 0) >> 1;
    return { q, owner, def, parries: def?.parries === 1, x0: q.x - half, y0: q.y - half - (def ? hitTail(def, dropStart(q, def), q.y) : 0), x1: q.x + half, y1: q.y + half, gone: false };
  });
  if (!all.some((a) => a.parries)) return;
  for (const s of all) {
    if (!s.parries || s.gone) continue;
    for (const o of all) {
      if (o.gone || s.gone || o.q.owner === s.q.owner || !o.owner || isAlly(s.owner?.side ?? NO_SIDE, o.owner)) continue;
      if (o.x0 >= s.x1 || o.x1 <= s.x0 || o.y0 >= s.y1 || o.y1 <= s.y0) continue;
      o.gone = true;
      if (o.parries) s.gone = true;
      else if (s.owner) {
        if (s.owner.parried.length === 0) rewardParry(ctx, s.owner, s.q.slot, s.def!);
        s.owner.parried = [...s.owner.parried, o.q.owner, shotId(o.q)];
        emit(ctx, 'parry', s.q.owner, o.q.owner, shotId(o.q), o.q.x, o.q.y);
      }
    }
  }
  ctx.state.projectiles = all.filter((a) => !a.gone).map((a) => a.q);
}

/** Moves every projectile; removes the ones that hit something or expired. */
export function updateProjectiles(ctx: StepContext): void {
  parry(ctx);
  const list = ctx.state.projectiles;
  let kept = 0;
  for (let i = 0; i < list.length; i++) {
    const q = list[i]!;
    if (stepProjectile(ctx, q)) list[kept++] = q;
  }
  list.length = kept;
}

/** Steps a move is divided into when looking for the point of contact. */
const SEGMENT = 256;

const along = (from: number, to: number, t: number): number => from + idiv((to - from) * t, SEGMENT);

/** The last step (0..SEGMENT-1) of a move before `blocked`. The end of the move is known to be blocked. */
function firstContact(x0: number, y0: number, x1: number, y1: number, blocked: (x: number, y: number) => boolean): number {
  let lo = 0, hi = SEGMENT;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (blocked(along(x0, x1, mid), along(y0, y1, mid))) hi = mid;
    else lo = mid;
  }
  return lo;
}

/** The height at which a projectile that just drops (from rest) appeared. */
export function dropStart(q: Readonly<ProjectileState>, def: SpellDef): number {
  return q.y - idiv(def.gravity * q.age * (q.age + 1), 2);
}

/** How far the hitbox against players reaches up beyond its square, at height y: never past where it appeared. */
export function hitTail(def: SpellDef, top: number, y: number): number {
  return Math.min(def.tail, Math.max(0, y - top));
}

function stepProjectile(ctx: StepContext, q: ProjectileState): boolean {
  const def = asReleased(ctx.spellOf(ctx.state.players.find((p) => p.id === q.owner), q.spell), q);
  const top = def ? dropStart(q, def) : 0;
  if (!def || ++q.age > def.lifetimeTicks) return false;
  q.vy += def.gravity;
  const half = def.size >> 1, terrainHalf = def.terrainSize >> 1;
  const side = sideOf(ctx, q.owner);
  const target = (x: number, y: number): PlayerState | null =>
    playerAt(ctx, q, side, x, y, half, def.size, hitTail(def, top, y));
  // Sub-steps shorter than either hitbox, so nothing thin is skipped.
  const maxStep = Math.max(1, Math.min(def.size, def.terrainSize) - 1);
  const dist = Math.max(Math.abs(q.vx), Math.abs(q.vy));
  const n = Math.max(1, idiv(dist + maxStep - 1, maxStep));
  const sx = q.x, sy = q.y;
  // Still inside what it appeared in: never happens to one that has been free, since that stops outside.
  const inTerrain = q.age <= def.terrainGraceTicks && terrainAt(ctx, sx, sy, terrainHalf, def.terrainSize);
  let fx = sx, fy = sy; // last free position
  for (let k = 1; k <= n; k++) {
    const nx = sx + idiv(q.vx * k, n), ny = sy + idiv(q.vy * k, n);
    if (def.pierce) {
      for (let victim = target(nx, ny); victim; victim = target(nx, ny)) {
        q.hits = [...q.hits, victim.id];
        strike(ctx, victim, def, q.owner, q.vx, q.vy);
      }
    } else if (target(nx, ny)) {
      const t = firstContact(fx, fy, nx, ny, (x, y) => target(x, y) !== null);
      const victim = target(along(fx, nx, t + 1), along(fy, ny, t + 1))!;
      q.x = along(fx, nx, t); // just outside, so the blast pushes the victim away and not onwards from within
      q.y = along(fy, ny, t);
      directHit(ctx, q, def, victim);
      return false;
    }
    if (!inTerrain && terrainAt(ctx, nx, ny, terrainHalf, def.terrainSize)) {
      const t = firstContact(fx, fy, nx, ny, (x, y) => terrainAt(ctx, x, y, terrainHalf, def.terrainSize));
      q.x = along(fx, nx, t);
      q.y = along(fy, ny, t);
      if (def.onTerrain === TerrainHit.Explode) explode(ctx, q, def, null);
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

/** How far back a spell cast by someone with this view delay checks its targets (lag compensation). */
export function rewindFor(ctx: StepContext, viewDelay: number): number {
  return Math.min(viewDelay, ctx.cfg.maxRewindTicks);
}

const box = { x: 0, y: 0 };

/** Where target p was `rewind` ticks ago (its current position when rewind is 0). */
export function rewoundPosition(ctx: StepContext, p: Readonly<PlayerState>, rewind: number, out: { x: number; y: number }): void {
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

/** The side of whoever cast something. Someone who has left has none. */
export function sideOf(ctx: StepContext, owner: number): number {
  return ctx.state.players.find((p) => p.id === owner)?.side ?? NO_SIDE;
}

/** Whether what `owner`, on `side`, casts can hit this player now. */
export function isTarget(p: Readonly<PlayerState>, owner: number, side: number): boolean {
  return p.id !== owner && !isAlly(side, p) && isVulnerable(p);
}

/** Whether a player was in an area `rewind` ticks ago. */
export function isIn(ctx: StepContext, p: Readonly<PlayerState>, rewind: number, x0: number, y0: number, x1: number, y1: number): boolean {
  rewoundPosition(ctx, p, rewind, box);
  return x0 < box.x + ctx.cfg.width && box.x < x1 && y0 < box.y + ctx.cfg.height && box.y < y1;
}

/** Lowest-id vulnerable opponent of the owner overlapping the projectile, and not hit by it before, rewound for lag compensation. It flies through allies. */
function playerAt(ctx: StepContext, q: ProjectileState, side: number, x: number, y: number, half: number, size: number, tail: number): PlayerState | null {
  const x0 = x - half, y0 = y - half - tail, x1 = x0 + size, y1 = y - half + size;
  for (const p of ctx.state.players) {
    if (isTarget(p, q.owner, side) && !q.hits.includes(p.id) && isIn(ctx, p, q.rewind, x0, y0, x1, y1)) return p;
  }
  return null;
}

/** After a freeze is broken, direct hits still count for this long, so that all of a fan does: 50 ms, and the tick of the hit itself. */
const SHATTER_TICKS = seconds(0.05) + 1;

/** The damage of a direct hit. More if it breaks a freeze, or one has only just been broken. */
function shatter(ctx: StepContext, victim: PlayerState, def: SpellDef): number {
  const frozen = statusOf(victim, StatusId.Frozen) !== undefined;
  if (def.shatterPct <= 0 || !isVulnerable(victim) || !(frozen || statusOf(victim, StatusId.Shattered))) return def.directDamage;
  if (frozen) {
    endStatus(victim, StatusId.Frozen);
    giveStatus(victim, { status: StatusId.Shattered, ticks: SHATTER_TICKS, power: 1 }, ctx.tick);
  }
  return idiv(def.directDamage * (100 + def.shatterPct), 100);
}

/** All that a direct hit with a spell does to its victim, whom it pushes along (dx, dy). */
export function strike(ctx: StepContext, victim: PlayerState, def: SpellDef, owner: number, dx: number, dy: number): void {
  knockback(victim, dx, dy, def.directKnockback);
  if (isImmune(victim)) return applyDamage(ctx, victim, def.directDamage, owner); // neither frozen nor shattered
  applyDamage(ctx, victim, shatter(ctx, victim, def), owner);
  if (def.freezeTicks > 0 && isAlive(victim)) {
    const caster = ctx.state.players.find((p) => p.id === owner), { freezeBonusPct, freezeBonusTicks } = caster ? ctx.statsOf(caster) : ctx.cfg;
    const power = Math.min(MAX_STATUS_POWER, def.freezePct + freezeBonusPct);
    giveStatus(victim, { status: StatusId.Frozen, ticks: def.freezeTicks + freezeBonusTicks, power }, ctx.tick);
  }
  if (def.staggerTicks > 0 && isAlive(victim)) stagger(victim, def.staggerTicks, ctx.tick);
}

/** Stops somebody dead. Whatever pushes them after that still does. */
function stagger(p: PlayerState, ticks: number, tick: number): void {
  p.vx = p.vy = 0;
  p.dashTicks = p.jumpBuffer = 0;
  p.levitating = p.jumped = 0;
  giveStatus(p, { status: StatusId.Staggered, ticks, power: 1 }, tick);
}

function directHit(ctx: StepContext, q: ProjectileState, def: SpellDef, victim: PlayerState): void {
  strike(ctx, victim, def, q.owner, q.vx, q.vy);
  explode(ctx, q, def, victim);
}

function explode(ctx: StepContext, q: ProjectileState, def: SpellDef, hitDirectly: PlayerState | null): void {
  ctx.events.push({ tick: ctx.tick, type: 'explode', player: q.owner, other: q.spell, value: shotId(q), x: q.x, y: q.y, ...(q.charged ? { charged: true } : {}) });
  splash(ctx, def, q, hitDirectly ? [hitDirectly.id] : [], true);
}

/** Where a spell goes off, whose it is, and how far back it checks its targets. */
interface Impact {
  readonly owner: number;
  readonly x: number;
  readonly y: number;
  readonly rewind: number;
}

/**
 * Splash: damage and knockback fall off linearly from the impact point to
 * splashRadius, measured to the nearest point of each player's box (only to
 * the side for a wave, which has a splashHeight). The
 * caster can get the knockback (fireball jumps) but never the damage, and
 * those hit directly get only the knockback: they have taken the direct
 * damage. Allies of the caster feel nothing.
 */
export function splash(ctx: StepContext, def: SpellDef, q: Impact, hitDirectly: readonly number[], pushesCaster: boolean): void {
  const R = def.splashRadius;
  if (R <= 0) return;
  const { width, height } = ctx.cfg;
  const side = sideOf(ctx, q.owner);
  for (const p of ctx.state.players) {
    const own = p.id === q.owner;
    if (own ? !pushesCaster || !isVulnerable(p) : !isTarget(p, q.owner, side)) continue;
    rewoundPosition(ctx, p, own ? 0 : q.rewind, box);
    const dx = Math.max(box.x - q.x, 0, q.x - (box.x + width));
    const dy = Math.max(box.y - q.y, 0, q.y - (box.y + height));
    const wave = def.splashHeight > 0;
    if (wave && dy >= def.splashHeight) continue;
    const d = wave ? dx : isqrt(dx * dx + dy * dy);
    if (d >= R) continue;
    const falloff = R - d;
    knockback(p, box.x + (width >> 1) - q.x, box.y + (height >> 1) - q.y, idiv(def.splashKnockback * falloff, R));
    if (!own && !hitDirectly.includes(p.id)) applyDamage(ctx, p, idiv(def.splashDamage * falloff, R), q.owner);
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
