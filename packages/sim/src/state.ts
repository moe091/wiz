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
  /** Buttons held this tick. Kept in state so a snapshot can be stepped without new input. */
  buttons: number;
  prevButtons: number;
  /** Aim angle from the latest input (see AIM_STEPS). */
  aim: number;
}

/** Serialization order. Append only; bump STATE_VERSION on any change. */
export const PLAYER_FIELDS = [
  'id', 'x', 'y', 'vx', 'vy', 'facing', 'grounded', 'groundId', 'coyote', 'jumpBuffer',
  'dropTicks', 'mana', 'manaDelay', 'dashTicks', 'dashCooldown', 'buttons', 'prevButtons',
  'levitating', 'aim',
] as const satisfies readonly (keyof PlayerState)[];

type MissingField = Exclude<keyof PlayerState, (typeof PLAYER_FIELDS)[number]>;
// Compile error if a PlayerState field is missing from PLAYER_FIELDS.
const _allFieldsSerialized: MissingField extends never ? true : MissingField = true;
void _allFieldsSerialized;

export interface SimState {
  tick: number;
  rng: number;
  /** Sorted by id. */
  players: PlayerState[];
}

export const STATE_VERSION = 3;
const HEADER = 4;

export function createPlayer(id: number, x: number, y: number, maxMana: number): PlayerState {
  return {
    id, x, y, vx: 0, vy: 0, facing: 1, grounded: 0, groundId: -1, coyote: 0, jumpBuffer: 0,
    dropTicks: 0, mana: maxMana, manaDelay: 0, dashTicks: 0, dashCooldown: 0, buttons: 0, prevButtons: 0,
    levitating: 0, aim: 0,
  };
}

export function writeState(s: SimState): Int32Array {
  const out = new Int32Array(HEADER + s.players.length * PLAYER_FIELDS.length);
  out[0] = STATE_VERSION;
  out[1] = s.tick;
  out[2] = s.rng;
  out[3] = s.players.length;
  let o = HEADER;
  for (const p of s.players) {
    for (const f of PLAYER_FIELDS) out[o++] = p[f];
  }
  return out;
}

export function readState(data: Int32Array): SimState {
  if (data[0] !== STATE_VERSION) throw new RangeError(`snapshot version ${data[0]} != ${STATE_VERSION}`);
  const count = data[3]!;
  if (data.length !== HEADER + count * PLAYER_FIELDS.length) throw new RangeError('snapshot length mismatch');
  const players: PlayerState[] = [];
  let o = HEADER;
  for (let i = 0; i < count; i++) {
    const p = {} as PlayerState;
    for (const f of PLAYER_FIELDS) p[f] = data[o++]!;
    players.push(p);
  }
  return { tick: data[1]!, rng: data[2]!, players };
}

/**
 * Copies `src` into `dst`, reusing dst's player objects. For keeping the
 * previous tick around (render interpolation) without allocating per tick.
 */
export function copyState(src: Readonly<SimState>, dst: SimState = { tick: 0, rng: 0, players: [] }): SimState {
  dst.tick = src.tick;
  dst.rng = src.rng;
  const n = src.players.length;
  for (let i = 0; i < n; i++) {
    const from = src.players[i]!;
    let to = dst.players[i];
    if (!to) {
      to = {} as PlayerState;
      dst.players.push(to);
    }
    for (const f of PLAYER_FIELDS) to[f] = from[f];
  }
  dst.players.length = n;
  return dst;
}
