import { HISTORY_TICKS } from './config.js';
import { NO_SPELL, SPELL_SLOTS, type Loadout } from './spells.js';

/**
 * Everything that changes during a match lives in SimState, and every field
 * is an int32. That keeps snapshots trivial (a flat Int32Array), makes
 * hashing exact, and makes rollback a memcpy.
 */
export interface PlayerState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  grounded: number;
  /** Solid the player is standing on, or -1. Used to carry riders on moving platforms. */
  groundId: number;
  coyote: number;
  jumpBuffer: number;
  dropTicks: number;
  mana: number;
  manaDelay: number;
  dashTicks: number;
  dashCooldown: number;
  /** 1 while levitation is lifting the player (lets hold-jump levitation keep rising). */
  levitating: number;
  /** 1 while rising from a jump: only then does releasing Jump cut the rise short. */
  jumped: number;
  /** Buttons held this tick. Kept in state so a snapshot can be stepped without new input. */
  buttons: number;
  prevButtons: number;
  /** Aim angle from the latest input (see AIM_STEPS). */
  aim: number;
  /** viewDelay from the latest input. */
  viewDelay: number;

  hp: number;
  /** > 0 while dead: ticks until respawn. */
  respawnTicks: number;
  /** > 0 right after respawning: immune to damage and knockback. */
  spawnProtect: number;
  /** SpellId equipped in each slot, or NO_SPELL (see SPELL_SLOTS). */
  spell0: number;
  spell1: number;
  /** Spell slot being wound up, or -1. */
  castSlot: number;
  /** Ticks until the wound-up spell is released. */
  castTicks: number;
  /** Aim and viewDelay locked in when the cast started. */
  castAim: number;
  castView: number;
  cooldown0: number;
  cooldown1: number;
  /** Last player to damage this one (kill credit), or -1. */
  lastHitBy: number;
  kills: number;
  deaths: number;

  /**
   * Positions over the last HISTORY_TICKS ticks, written at index tick %
   * HISTORY_TICKS. Lag compensation checks hits against these.
   */
  hx: number[];
  hy: number[];
}

type ScalarKey = Exclude<keyof PlayerState, 'hx' | 'hy'>;

/** Serialization order. Append only; bump STATE_VERSION on any change. */
export const PLAYER_FIELDS = [
  'id', 'x', 'y', 'vx', 'vy', 'facing', 'grounded', 'groundId', 'coyote', 'jumpBuffer',
  'dropTicks', 'mana', 'manaDelay', 'dashTicks', 'dashCooldown', 'buttons', 'prevButtons',
  'levitating', 'aim', 'viewDelay', 'hp', 'respawnTicks', 'spawnProtect', 'castSlot', 'castTicks',
  'castAim', 'castView', 'cooldown0', 'cooldown1', 'lastHitBy', 'kills', 'deaths', 'jumped',
  'spell0', 'spell1',
] as const satisfies readonly ScalarKey[];

type MissingField = Exclude<ScalarKey, (typeof PLAYER_FIELDS)[number]>;
// Compile error if a PlayerState field is missing from PLAYER_FIELDS.
const _allFieldsSerialized: MissingField extends never ? true : MissingField = true;
void _allFieldsSerialized;

/** A spell projectile in flight. Center position; square hitbox of the spell's size. */
export interface ProjectileState {
  owner: number;
  /** Tick the projectile appeared. With owner and slot, a stable identity across client and server. */
  spawnTick: number;
  slot: number;
  /** SpellId. */
  spell: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  /** Ticks targets are rewound for this projectile's hit tests (lag compensation). */
  rewind: number;
}

export const PROJECTILE_FIELDS = [
  'owner', 'spawnTick', 'slot', 'spell', 'x', 'y', 'vx', 'vy', 'age', 'rewind',
] as const satisfies readonly (keyof ProjectileState)[];

type MissingProjectileField = Exclude<keyof ProjectileState, (typeof PROJECTILE_FIELDS)[number]>;
const _allProjectileFields: MissingProjectileField extends never ? true : MissingProjectileField = true;
void _allProjectileFields;

/** Stable key for a projectile (rendering, event de-duplication). */
export function projectileKey(p: Readonly<ProjectileState>): string {
  return `${p.owner}:${p.spawnTick}:${p.slot}`;
}

export interface SimState {
  tick: number;
  rng: number;
  /** Sorted by id. */
  players: PlayerState[];
  /** In spawn order (spawn tick, then owner id): deterministic on every peer. */
  projectiles: ProjectileState[];
}

export const STATE_VERSION = 5;
const HEADER = 5;
const PLAYER_INTS = PLAYER_FIELDS.length + HISTORY_TICKS * 2;

export function createPlayer(id: number, x: number, y: number, maxMana: number, maxHp: number, loadout: Loadout = []): PlayerState {
  const p: PlayerState = {
    id, x, y, vx: 0, vy: 0, facing: 1, grounded: 0, groundId: -1, coyote: 0, jumpBuffer: 0,
    dropTicks: 0, mana: maxMana, manaDelay: 0, dashTicks: 0, dashCooldown: 0, buttons: 0, prevButtons: 0,
    levitating: 0, jumped: 0, aim: 0, viewDelay: 0, hp: maxHp, respawnTicks: 0, spawnProtect: 0, castSlot: -1,
    castTicks: 0, castAim: 0, castView: 0, cooldown0: 0, cooldown1: 0, lastHitBy: -1, kills: 0, deaths: 0,
    spell0: NO_SPELL, spell1: NO_SPELL,
    hx: new Array<number>(HISTORY_TICKS).fill(x), hy: new Array<number>(HISTORY_TICKS).fill(y),
  };
  SPELL_SLOTS.forEach((s, slot) => (p[s.spell] = loadout[slot] ?? NO_SPELL));
  return p;
}

export function writeState(s: Readonly<SimState>): Int32Array {
  const out = new Int32Array(HEADER + s.players.length * PLAYER_INTS + s.projectiles.length * PROJECTILE_FIELDS.length);
  out[0] = STATE_VERSION;
  out[1] = s.tick;
  out[2] = s.rng;
  out[3] = s.players.length;
  out[4] = s.projectiles.length;
  let o = HEADER;
  for (const p of s.players) {
    for (const f of PLAYER_FIELDS) out[o++] = p[f];
    for (let i = 0; i < HISTORY_TICKS; i++) out[o++] = p.hx[i]!;
    for (let i = 0; i < HISTORY_TICKS; i++) out[o++] = p.hy[i]!;
  }
  for (const q of s.projectiles) for (const f of PROJECTILE_FIELDS) out[o++] = q[f];
  return out;
}

export function readState(data: Int32Array): SimState {
  if (data[0] !== STATE_VERSION) throw new RangeError(`snapshot version ${data[0]} != ${STATE_VERSION}`);
  const np = data[3]!, nq = data[4]!;
  if (np < 0 || nq < 0 || data.length !== HEADER + np * PLAYER_INTS + nq * PROJECTILE_FIELDS.length) {
    throw new RangeError('snapshot length mismatch');
  }
  let o = HEADER;
  const players: PlayerState[] = [];
  for (let i = 0; i < np; i++) {
    const p = { hx: [], hy: [] } as unknown as PlayerState;
    for (const f of PLAYER_FIELDS) p[f] = data[o++]!;
    for (let k = 0; k < HISTORY_TICKS; k++) p.hx.push(data[o++]!);
    for (let k = 0; k < HISTORY_TICKS; k++) p.hy.push(data[o++]!);
    players.push(p);
  }
  const projectiles: ProjectileState[] = [];
  for (let i = 0; i < nq; i++) {
    const q = {} as ProjectileState;
    for (const f of PROJECTILE_FIELDS) q[f] = data[o++]!;
    projectiles.push(q);
  }
  return { tick: data[1]!, rng: data[2]!, players, projectiles };
}

/**
 * Copies `src` into `dst`, reusing dst's objects. For keeping the previous
 * tick around (render interpolation) without allocating per tick.
 */
export function copyState(
  src: Readonly<SimState>,
  dst: SimState = { tick: 0, rng: 0, players: [], projectiles: [] },
): SimState {
  dst.tick = src.tick;
  dst.rng = src.rng;
  for (let i = 0; i < src.players.length; i++) {
    const from = src.players[i]!;
    let to = dst.players[i];
    if (!to) {
      to = { hx: [], hy: [] } as unknown as PlayerState;
      dst.players.push(to);
    }
    for (const f of PLAYER_FIELDS) to[f] = from[f];
    to.hx.length = to.hy.length = 0;
    to.hx.push(...from.hx);
    to.hy.push(...from.hy);
  }
  dst.players.length = src.players.length;
  for (let i = 0; i < src.projectiles.length; i++) {
    const from = src.projectiles[i]!;
    let to = dst.projectiles[i];
    if (!to) {
      to = {} as ProjectileState;
      dst.projectiles.push(to);
    }
    for (const f of PROJECTILE_FIELDS) to[f] = from[f];
  }
  dst.projectiles.length = src.projectiles.length;
  return dst;
}
