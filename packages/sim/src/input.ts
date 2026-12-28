/**
 * Per-tick player input. This is the only thing a player contributes to the
 * simulation, so it is also exactly what goes over the network and into
 * replays: keep it small, integer-only and versioned through INPUT_BYTES.
 */
export const Button = {
  Left: 1 << 0,
  Right: 1 << 1,
  Up: 1 << 2,
  Down: 1 << 3,
  Jump: 1 << 4,
  Levitate: 1 << 5,
  Dash: 1 << 6,
  /** Spell slot 0 (primary). */
  Cast1: 1 << 7,
  /** Spell slot 1 (secondary). */
  Cast2: 1 << 8,
  Cast3: 1 << 9,
  Cast4: 1 << 10,
  Cast5: 1 << 11,
} as const;

export const BUTTON_MASK = (1 << 12) - 1;

/** Largest viewDelay a client can claim. The sim caps the actual rewind further (maxRewindTicks). */
export const MAX_VIEW_DELAY = 255;

/**
 * Aim is an angle in 1/AIM_STEPS of a full turn. 0 points right (+x) and
 * angles increase clockwise on screen (towards +y, which points down).
 */
export const AIM_STEPS = 4096;
export const AIM_MASK = AIM_STEPS - 1;

export interface InputFrame {
  /** Bitfield of Button values held this tick. */
  readonly buttons: number;
  /** Aim direction, 0..AIM_STEPS-1. */
  readonly aim: number;
  /**
   * How many ticks in the past this player sees other players (online: lead
   * plus interpolation delay; offline: 0). Drives lag compensation for hits.
   */
  readonly viewDelay: number;
  /**
   * World position the player is pointing at, in whole px: what drawn spells
   * follow. 0, 0 without a pointer.
   */
  readonly pointX: number;
  readonly pointY: number;
}

export const NEUTRAL_INPUT: InputFrame = Object.freeze({ buttons: 0, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 });

/** Points further out than this (px, either way) are off any map. Fits an i16. */
export const MAX_POINT = 32767;

/** Wire size of one frame: u16 buttons, u16 aim, u8 viewDelay, i16 pointX, i16 pointY (little-endian). */
export const INPUT_BYTES = 9;

const clampPoint = (v: number): number => Math.min(Math.max(v | 0, -MAX_POINT), MAX_POINT);

/** Clamps a frame to valid values. Anything from outside (network, replays) goes through this. */
export function sanitizeInput(f: InputFrame): InputFrame {
  return {
    buttons: (f.buttons | 0) & BUTTON_MASK,
    aim: (f.aim | 0) & AIM_MASK,
    viewDelay: Math.min(Math.max(f.viewDelay | 0, 0), MAX_VIEW_DELAY),
    pointX: clampPoint(f.pointX),
    pointY: clampPoint(f.pointY),
  };
}

export function inputEquals(a: InputFrame, b: InputFrame): boolean {
  return a.buttons === b.buttons && a.aim === b.aim && a.viewDelay === b.viewDelay
    && a.pointX === b.pointX && a.pointY === b.pointY;
}

export function encodeInput(f: InputFrame, out: Uint8Array, offset = 0): void {
  if (offset < 0 || offset + INPUT_BYTES > out.length) throw new RangeError('input buffer too small');
  const b = f.buttons & 0xffff, a = f.aim & 0xffff;
  out[offset] = b & 0xff;
  out[offset + 1] = b >>> 8;
  out[offset + 2] = a & 0xff;
  out[offset + 3] = a >>> 8;
  out[offset + 4] = Math.min(Math.max(f.viewDelay | 0, 0), MAX_VIEW_DELAY);
  const x = clampPoint(f.pointX), y = clampPoint(f.pointY);
  out[offset + 5] = x & 0xff;
  out[offset + 6] = (x >>> 8) & 0xff;
  out[offset + 7] = y & 0xff;
  out[offset + 8] = (y >>> 8) & 0xff;
}

/** Decodes and sanitizes, so a malformed packet can never produce an invalid frame. */
export function decodeInput(bytes: Uint8Array, offset = 0): InputFrame {
  if (offset < 0 || offset + INPUT_BYTES > bytes.length) throw new RangeError('input buffer too small');
  return sanitizeInput({
    buttons: bytes[offset]! | (bytes[offset + 1]! << 8),
    aim: bytes[offset + 2]! | (bytes[offset + 3]! << 8),
    viewDelay: bytes[offset + 4]!,
    pointX: ((bytes[offset + 5]! | (bytes[offset + 6]! << 8)) << 16) >> 16, // sign-extends
    pointY: ((bytes[offset + 7]! | (bytes[offset + 8]! << 8)) << 16) >> 16,
  });
}
