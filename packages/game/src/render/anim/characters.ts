import type { PlayerAnim } from './playerAnim.js';

/** One animation of a character: frames of an animation in its atlas ("<from>/<i>"). */
export interface ClipDef {
  /** Animation folder in the atlas. */
  readonly from: string;
  /** Frame indices to use, in order; all of them when omitted. */
  readonly frames?: readonly number[];
  readonly fps: number;
  readonly loop: boolean;
}

/**
 * How to draw a character from a packed atlas (see `npm run art`). Pure data:
 * new or replaced art means a new entry here, not new code.
 */
export interface CharacterDef {
  /** Texture key; also the atlas file name. */
  readonly key: string;
  /** Path under assets/, without extension: `${atlas}.png` + `${atlas}.json`. */
  readonly atlas: string;
  /** Where the feet are in an (untrimmed) frame, in packed pixels. Lined up with the bottom centre of the hitbox. */
  readonly feet: { readonly x: number; readonly y: number };
  /** Packed pixels -> world pixels. */
  readonly scale: number;
  /** Feet to top of the head in world pixels, for placing health bars. */
  readonly height: number;
  /** Which way the art faces. */
  readonly facing: 1 | -1;
  /** Animations the art has; missing ones fall back (see pickPlayerLook). Needs at least idle. */
  readonly clips: Partial<Record<PlayerAnim, ClipDef>> & { readonly idle: ClipDef };
}

/**
 * Placeholder stick figure (packed at half size with a white outline: feet at
 * y 193 of a 256 frame, ~90 px tall, so ~45 px in the world over a 36 px hitbox).
 * Its jump animation is crouch, stretch, tuck, land, stand.
 */
export const PLAYER_CHARACTER: CharacterDef = {
  key: 'player',
  atlas: 'characters/player',
  feet: { x: 128, y: 193 },
  scale: 0.5,
  height: 46,
  facing: 1,
  clips: {
    idle: { from: 'idle', fps: 10, loop: true },
    run: { from: 'run', fps: 16, loop: true },
    rise: { from: 'jump', frames: [1], fps: 1, loop: false },
    fall: { from: 'jump', frames: [2], fps: 1, loop: false },
    dash: { from: 'run', frames: [1], fps: 1, loop: false },
    // Holds the jump's stretched pose, so hold-jump levitation flows straight on from the rise.
    levitate: { from: 'jump', frames: [1], fps: 1, loop: false },
  },
};

export const CHARACTERS: readonly CharacterDef[] = [PLAYER_CHARACTER];
