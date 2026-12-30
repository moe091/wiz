import { HISTORY_TICKS } from './config.js';
import { idiv } from './fixed.js';
import { isStatus, type Status } from './statuses.js';
import type { Build } from './upgrades.js';
import { MAX_SHOTS, NO_SPELL, SPELL_SLOTS, type Loadout } from './spells.js';

/**
 * Everything that changes during a match lives in SimState, and every field
 * is an int32. That keeps snapshots trivial (a flat Int32Array), makes
 * hashing exact, and makes rollback a memcpy.
 */
export interface PlayerState {
  id: number;
  /** Players on the same side can't hurt each other. NO_SIDE: on their own. */
  side: number;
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
  /** Slot of the slam they are in the middle of, or -1 (motions/slam.ts). */
  slamSlot: number;
  /** Tick at which their latest slam began. Kept afterwards: clients tell by it that one has landed. */
  slamTick: number;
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
  /** World position pointed at, from the latest input (px). */
  pointX: number;
  pointY: number;

  hp: number;
  /** The part of a point of health on top of hp, in HP_FRACTIONS. */
  hpFrac: number;
  /** > 0 while dead: ticks until respawn. */
  respawnTicks: number;
  /** > 0 right after respawning: immune to damage and knockback. */
  spawnProtect: number;
  /** SpellId equipped in each slot, or NO_SPELL (see SPELL_SLOTS). */
  spell0: number;
  spell1: number;
  spell2: number;
  spell3: number;
  spell4: number;
  /** Spell slot being wound up, or -1. */
  castSlot: number;
  /** Ticks until the wound-up spell is released. */
  castTicks: number;
  /** Aim and viewDelay locked in when the cast started. */
  castAim: number;
  castView: number;
  cooldown0: number;
  cooldown1: number;
  cooldown2: number;
  cooldown3: number;
  cooldown4: number;
  /** Bit per slot whose button has to be let go before that slot draws again. */
  castLock: number;
  /** Last player to damage this one (kill credit), or -1. */
  lastHitBy: number;
  /** Tick of the latest hit that did nothing as they were immune, or -1, and whose it was. No health tells of it, so clients go by this. */
  blockedTick: number;
  blockedBy: number;
  kills: number;
  deaths: number;

  /** Upgrades picked so far: they decide the player's stats (statsOf). Replaced, never changed in place. */
  upgrades: Build;
  /** Players this slam has hit: each only once. Replaced, never changed in place. */
  slamHits: readonly number[];
  /** Projectiles that their last spell that parries has destroyed: owner, shotId, owner, shotId... So that others can tell that those didn't explode. */
  parried: readonly number[];
  /** What they are under for now, at most one of each kind. Replaced, never changed in place. */
  statuses: readonly Status[];

  /**
   * Positions over the last HISTORY_TICKS ticks, written at index tick %
   * HISTORY_TICKS. Lag compensation checks hits against these.
   */
  hx: number[];
  hy: number[];
}

type ScalarKey = Exclude<keyof PlayerState, 'hx' | 'hy' | 'upgrades' | 'statuses' | 'slamHits' | 'parried'>;

/** Serialization order. Append only; bump STATE_VERSION on any change. */
export const PLAYER_FIELDS = [
  'id', 'x', 'y', 'vx', 'vy', 'facing', 'grounded', 'groundId', 'coyote', 'jumpBuffer',
  'dropTicks', 'mana', 'manaDelay', 'dashTicks', 'dashCooldown', 'buttons', 'prevButtons',
  'levitating', 'aim', 'viewDelay', 'hp', 'respawnTicks', 'spawnProtect', 'castSlot', 'castTicks',
  'castAim', 'castView', 'cooldown0', 'cooldown1', 'lastHitBy', 'kills', 'deaths', 'jumped',
  'spell0', 'spell1', 'pointX', 'pointY', 'castLock',
  'side', 'hpFrac',
  'spell2', 'spell3', 'spell4', 'cooldown2', 'cooldown3', 'cooldown4', 'slamSlot', 'slamTick',
  'blockedTick', 'blockedBy',
] as const satisfies readonly ScalarKey[];

type MissingField = Exclude<ScalarKey, (typeof PLAYER_FIELDS)[number]>;
// Compile error if a PlayerState field is missing from PLAYER_FIELDS.
const _allFieldsSerialized: MissingField extends never ? true : MissingField = true;
void _allFieldsSerialized;

export const NO_SIDE = -1;

/** Whether something cast by someone on `side` leaves this player alone. */
export const isAlly = (side: number, p: Readonly<PlayerState>): boolean => side !== NO_SIDE && p.side === side;

/** A spell projectile in flight. Center position; square hitbox of the spell's size. */
export interface ProjectileState {
  owner: number;
  /** Tick the projectile appeared. With owner, slot and shot, a stable identity across client and server (projectileKey). */
  spawnTick: number;
  slot: number;
  /** Which one it is of those from the same cast, below MAX_SHOTS. */
  shot: number;
  /** SpellId. */
  spell: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  /** Ticks targets are rewound for this projectile's hit tests (lag compensation). */
  rewind: number;
  /** 1: released charged (asReleased). */
  charged: number;
  /** Players it has gone through. Lists are replaced, never changed in place. */
  hits: readonly number[];
}

export const PROJECTILE_FIELDS = [
  'owner', 'spawnTick', 'slot', 'shot', 'spell', 'x', 'y', 'vx', 'vy', 'age', 'rewind', 'charged',
] as const satisfies readonly (keyof ProjectileState)[];

type MissingProjectileField = Exclude<keyof ProjectileState, (typeof PROJECTILE_FIELDS)[number] | 'hits'>;
const _allProjectileFields: MissingProjectileField extends never ? true : MissingProjectileField = true;
void _allProjectileFields;

/** Leaves room for more slots than there are. */
const SHOTS_PER_TICK = MAX_SHOTS * 16;

/** Tells a caster's projectiles apart, in one number: what 'explode' events carry. */
export const shotId = (q: Pick<ProjectileState, 'spawnTick' | 'slot' | 'shot'>): number => q.spawnTick * SHOTS_PER_TICK + q.slot * MAX_SHOTS + q.shot;
/** The tick at which the projectile with this shotId appeared. */
export const shotTick = (id: number): number => idiv(id, SHOTS_PER_TICK);

/** Stable key for a projectile (rendering, event de-duplication). */
export function projectileKey(q: Pick<ProjectileState, 'owner' | 'spawnTick' | 'slot' | 'shot'>): string {
  return `${q.owner}:${shotId(q)}`;
}

/**
 * A path being drawn for a drawn spell, or one that has been and is letting
 * its projectiles go (strokes.ts). Everything else about it (where the
 * projectiles appear, and when) follows from this and the SpellDef.
 */
export interface StrokeState {
  /** With owner, a stable identity across client and server. */
  owner: number;
  startTick: number;
  slot: number;
  /** SpellId. */
  spell: number;
  /** Tick the drawing was finished and cast, or -1 while drawing. */
  castTick: number;
  /** x, y, x, y... in units: a point every STROKE_SAMPLE_TICKS, then where the pointer is now. */
  points: number[];
}

export const STROKE_FIELDS = ['owner', 'startTick', 'slot', 'spell', 'castTick'] as const satisfies readonly (keyof StrokeState)[];

type MissingStrokeField = Exclude<keyof StrokeState, (typeof STROKE_FIELDS)[number] | 'points'>;
const _allStrokeFields: MissingStrokeField extends never ? true : MissingStrokeField = true;
void _allStrokeFields;

/** A spell that stays in one place for a time (fields.ts). Its shape follows from this, the tick and the SpellDef. */
export interface FieldState {
  /** With owner, a stable identity across client and server. */
  owner: number;
  startTick: number;
  slot: number;
  /** SpellId. */
  spell: number;
  x: number;
  y: number;
  /** Which way it goes from there: a unit vector, Q16. */
  dirX: number;
  dirY: number;
  /** How far it could reach (units): all of its length, or up to the wall in a beam's way. */
  length: number;
  /** Beams: the same direction as an angle, and how fast it is turning (TURN_STEPS, per tick). 0 for the rest. */
  angle: number;
  turn: number;
  /** Tick at which it goes off in a blast, or -1 as long as its caster keeps it up. */
  burstTick: number;
  /** Players the last pulse hit, and how many in a row have: id, count, id, count... Replaced, never changed in place. */
  streaks: readonly number[];
}

export const FIELD_FIELDS = ['owner', 'startTick', 'slot', 'spell', 'x', 'y', 'dirX', 'dirY', 'length', 'angle', 'turn', 'burstTick'] as const satisfies readonly (keyof FieldState)[];

type MissingFieldField = Exclude<keyof FieldState, (typeof FIELD_FIELDS)[number] | 'streaks'>;
const _allFieldFields: MissingFieldField extends never ? true : MissingFieldField = true;
void _allFieldFields;

/** The shrine being fought over, or announced (shrines.ts). */
export interface ShrineState {
  /** Which of the level's shrine areas. */
  area: number;
  /** Ticks until it opens; 0: it is open. */
  opensIn: number;
  /** Whose progress it is, or NO_SIDE at 0. */
  side: number;
  progress: number;
  /** Ticks since progress last moved. */
  pulse: number;
  /** Shrines claimed in this round, and by whom the last one was. */
  claims: number;
  lastSide: number;
  /** Player ticks spent in it since progress last moved, by side. As long as it has to be. */
  presence: number[];
}

export const SHRINE_FIELDS = ['area', 'opensIn', 'side', 'progress', 'pulse', 'claims', 'lastSide'] as const satisfies readonly (keyof ShrineState)[];

type MissingShrineField = Exclude<keyof ShrineState, (typeof SHRINE_FIELDS)[number] | 'presence'>;
const _allShrineFields: MissingShrineField extends never ? true : MissingShrineField = true;
void _allShrineFields;

export interface SimState {
  tick: number;
  rng: number;
  /** Sorted by id. */
  players: PlayerState[];
  /** In spawn order (spawn tick, then owner id): deterministic on every peer. */
  projectiles: ProjectileState[];
  /** In the order they were started (then owner id). */
  strokes: StrokeState[];
  /** In the order they were started (then owner id). */
  fields: FieldState[];
  /** Null in modes and levels without shrines. */
  shrine: ShrineState | null;
}

export const emptyState = (rng = 0): SimState => ({ tick: 0, rng, players: [], projectiles: [], strokes: [], fields: [], shrine: null });

export const STATE_VERSION = 20;
const HEADER = 8;
/** Without the upgrades, statuses and slam hits themselves, but with how many there are. */
const PLAYER_INTS = PLAYER_FIELDS.length + HISTORY_TICKS * 2 + 4;
/** id, until, power. */
const STATUS_INTS = 3;

export function createPlayer(id: number, x: number, y: number, maxMana: number, maxHp: number, loadout: Loadout = []): PlayerState {
  const p: PlayerState = {
    id, side: NO_SIDE, x, y, vx: 0, vy: 0, facing: 1, grounded: 0, groundId: -1, coyote: 0, jumpBuffer: 0,
    dropTicks: 0, mana: maxMana, manaDelay: 0, dashTicks: 0, dashCooldown: 0, slamSlot: -1, slamTick: -1, buttons: 0, prevButtons: 0,
    levitating: 0, jumped: 0, aim: 0, viewDelay: 0, pointX: 0, pointY: 0, castLock: 0, hp: maxHp, hpFrac: 0, respawnTicks: 0, spawnProtect: 0, castSlot: -1,
    castTicks: 0, castAim: 0, castView: 0, cooldown0: 0, cooldown1: 0, cooldown2: 0, cooldown3: 0, cooldown4: 0, lastHitBy: -1, blockedTick: -1, blockedBy: -1, kills: 0, deaths: 0,
    spell0: NO_SPELL, spell1: NO_SPELL, spell2: NO_SPELL, spell3: NO_SPELL, spell4: NO_SPELL, upgrades: [], statuses: [], slamHits: [], parried: [],
    hx: new Array<number>(HISTORY_TICKS).fill(x), hy: new Array<number>(HISTORY_TICKS).fill(y),
  };
  SPELL_SLOTS.forEach((s, slot) => (p[s.spell] = loadout[slot] ?? NO_SPELL));
  return p;
}

export function writeState(s: Readonly<SimState>): Int32Array {
  let size = HEADER + s.players.length * PLAYER_INTS + s.projectiles.length * PROJECTILE_FIELDS.length;
  for (const q of s.projectiles) size += 1 + q.hits.length;
  for (const f of s.fields) size += FIELD_FIELDS.length + 1 + f.streaks.length;
  for (const p of s.players) size += p.upgrades.length + p.statuses.length * STATUS_INTS + p.slamHits.length + p.parried.length;
  for (const k of s.strokes) size += STROKE_FIELDS.length + 1 + k.points.length;
  if (s.shrine) size += SHRINE_FIELDS.length + 1 + s.shrine.presence.length;
  const out = new Int32Array(size);
  out[0] = STATE_VERSION;
  out[1] = s.tick;
  out[2] = s.rng;
  out[3] = s.players.length;
  out[4] = s.projectiles.length;
  out[5] = s.strokes.length;
  out[6] = s.shrine ? 1 : 0;
  out[7] = s.fields.length;
  let o = HEADER;
  for (const p of s.players) {
    for (const f of PLAYER_FIELDS) out[o++] = p[f];
    for (let i = 0; i < HISTORY_TICKS; i++) out[o++] = p.hx[i]!;
    for (let i = 0; i < HISTORY_TICKS; i++) out[o++] = p.hy[i]!;
    out[o++] = p.upgrades.length;
    for (const id of p.upgrades) out[o++] = id;
    out[o++] = p.statuses.length;
    for (const s of p.statuses) {
      out[o++] = s.id;
      out[o++] = s.until;
      out[o++] = s.power;
    }
    out[o++] = p.slamHits.length;
    for (const id of p.slamHits) out[o++] = id;
    out[o++] = p.parried.length >> 1;
    for (const v of p.parried) out[o++] = v;
  }
  for (const q of s.projectiles) {
    for (const f of PROJECTILE_FIELDS) out[o++] = q[f];
    out[o++] = q.hits.length;
    for (const id of q.hits) out[o++] = id;
  }
  for (const k of s.strokes) {
    for (const f of STROKE_FIELDS) out[o++] = k[f];
    out[o++] = k.points.length;
    for (const v of k.points) out[o++] = v;
  }
  for (const f of s.fields) {
    for (const k of FIELD_FIELDS) out[o++] = f[k];
    out[o++] = f.streaks.length;
    for (const v of f.streaks) out[o++] = v;
  }
  if (s.shrine) {
    for (const f of SHRINE_FIELDS) out[o++] = s.shrine[f];
    out[o++] = s.shrine.presence.length;
    for (const v of s.shrine.presence) out[o++] = v;
  }
  return out;
}

export function readState(data: Int32Array): SimState {
  if (data[0] !== STATE_VERSION) throw new RangeError(`snapshot version ${data[0]} != ${STATE_VERSION}`);
  const np = data[3]!, nq = data[4]!, nk = data[5]!, nf = data[7]!;
  const fixed = HEADER + np * PLAYER_INTS + nq * PROJECTILE_FIELDS.length;
  if (!(np >= 0 && nq >= 0 && nk >= 0 && nf >= 0) || data.length < fixed) throw new RangeError('snapshot length mismatch');
  let o = HEADER;
  /** The next list, of things that take `size` ints each. */
  const list = (size: number): Int32Array => {
    const n = (data[o++] ?? -1) * size;
    if (!(n >= 0 && o + n <= data.length)) throw new RangeError('snapshot length mismatch');
    return data.subarray(o, (o += n));
  };
  const players: PlayerState[] = [];
  for (let i = 0; i < np; i++) {
    const p = { hx: [], hy: [] } as unknown as PlayerState;
    for (const f of PLAYER_FIELDS) p[f] = data[o++]!;
    for (let k = 0; k < HISTORY_TICKS; k++) p.hx.push(data[o++]!);
    for (let k = 0; k < HISTORY_TICKS; k++) p.hy.push(data[o++]!);
    p.upgrades = [...list(1)];
    const statuses: Status[] = [], ints = list(STATUS_INTS);
    for (let k = 0; k < ints.length; k += STATUS_INTS) {
      const id = ints[k]!;
      if (!isStatus(id)) throw new RangeError(`unknown status ${id}`);
      statuses.push({ id, until: ints[k + 1]!, power: ints[k + 2]! });
    }
    p.statuses = statuses;
    p.slamHits = [...list(1)];
    p.parried = [...list(2)];
    players.push(p);
  }
  // The rest can still be too short, now that the lists are read.
  if (o + nq * PROJECTILE_FIELDS.length > data.length) throw new RangeError('snapshot length mismatch');
  const projectiles: ProjectileState[] = [];
  for (let i = 0; i < nq; i++) {
    const q = {} as ProjectileState;
    for (const f of PROJECTILE_FIELDS) q[f] = data[o++]!;
    q.hits = [...list(1)];
    projectiles.push(q);
  }
  const strokes: StrokeState[] = [];
  for (let i = 0; i < nk; i++) {
    const n = data[o + STROKE_FIELDS.length] ?? -1, end = o + STROKE_FIELDS.length + 1 + n;
    if (n < 0 || n % 2 !== 0 || end > data.length) throw new RangeError('snapshot length mismatch');
    const k = {} as StrokeState;
    for (const f of STROKE_FIELDS) k[f] = data[o++]!;
    k.points = [...data.subarray(o + 1, end)];
    o = end;
    strokes.push(k);
  }
  const fields: FieldState[] = [];
  for (let i = 0; i < nf; i++) {
    const from = o + FIELD_FIELDS.length + 1, n = data[from - 1] ?? -1;
    if (n < 0 || n % 2 !== 0 || from + n > data.length) throw new RangeError('snapshot length mismatch');
    const f = { streaks: [...data.subarray(from, from + n)] as readonly number[] } as FieldState;
    for (const k of FIELD_FIELDS) f[k] = data[o++]!;
    o = from + n;
    fields.push(f);
  }
  let shrine: ShrineState | null = null;
  if (data[6]) {
    const from = o + SHRINE_FIELDS.length + 1, n = data[from - 1] ?? -1;
    if (n < 0 || from + n > data.length) throw new RangeError('snapshot length mismatch');
    shrine = { presence: [...data.subarray(from, from + n)] } as ShrineState;
    for (const f of SHRINE_FIELDS) shrine[f] = data[o++]!;
    o = from + n;
  }
  if (o !== data.length) throw new RangeError('snapshot length mismatch');
  return { tick: data[1]!, rng: data[2]!, players, projectiles, strokes, fields, shrine };
}

/**
 * Copies `src` into `dst`, reusing dst's objects. For keeping the previous
 * tick around (render interpolation) without allocating per tick.
 */
export function copyState(src: Readonly<SimState>, dst: SimState = emptyState()): SimState {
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
    to.upgrades = from.upgrades;
    to.statuses = from.statuses;
    to.slamHits = from.slamHits;
    to.parried = from.parried;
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
    to.hits = from.hits;
  }
  dst.projectiles.length = src.projectiles.length;
  dst.strokes = src.strokes.map((k) => ({ ...k, points: [...k.points] })); // few, and only now and then
  dst.fields = src.fields.map((f) => ({ ...f }));
  dst.shrine = src.shrine && { ...src.shrine, presence: [...src.shrine.presence] };
  return dst;
}
