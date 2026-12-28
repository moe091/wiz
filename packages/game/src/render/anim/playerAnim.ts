import { AIM_STEPS, SPELL_SLOTS, type PlayerConfig, type PlayerState } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';

/** Everything a character can be shown doing. A character's art covers some of these; the rest fall back. */
export const PLAYER_ANIMS = ['idle', 'run', 'rise', 'fall', 'dash', 'levitate', 'cast'] as const;
export type PlayerAnim = (typeof PLAYER_ANIMS)[number];

/** How long the cast pose holds after a spell goes off (ticks). */
export const CAST_POSE_TICKS = 12;

export interface PlayerLook {
  /** Preferred animations, best first: play the first one the character has. */
  readonly anims: readonly PlayerAnim[];
  readonly facing: 1 | -1;
  /** Playback speed multiplier (running animates with running speed). */
  readonly speed: number;
}

/**
 * Picks how a player looks from its state alone, never from events. That
 * keeps it right through rollback and re-simulation, and for remote players
 * drawn from snapshots, where events aren't available. Pure: no Phaser.
 */
export function pickPlayerLook(p: Readonly<PlayerState>, cfg: PlayerConfig, spellOf: RenderView['spellOf']): PlayerLook {
  const facing = p.facing < 0 ? -1 : 1;
  let base: PlayerAnim[];
  let speed = 1;
  if (p.dashTicks > 0) {
    return { anims: ['dash', 'run', 'idle'], facing: p.vx < 0 ? -1 : p.vx > 0 ? 1 : facing, speed: 1 };
  } else if (p.slamSlot >= 0) {
    return { anims: ['fall', 'rise', 'idle'], facing, speed: 1 };
  } else if (p.levitating) {
    base = ['levitate', 'rise', 'idle'];
  } else if (!p.grounded) {
    base = p.vy < 0 ? ['rise', 'fall', 'idle'] : ['fall', 'rise', 'idle'];
  } else if (Math.abs(p.vx) * 10 > cfg.maxRunSpeed) {
    base = ['run', 'idle'];
    speed = Math.min(1.5, Math.max(0.5, Math.abs(p.vx) / cfg.maxRunSpeed));
  } else {
    base = ['idle'];
  }
  if (isCasting(p, spellOf)) {
    // Face where the spell went, even when moving the other way.
    return { anims: ['cast', ...base], facing: aimFacing(p.castAim), speed };
  }
  // Standing still, face where you're aiming; moving, face where you're going.
  return { anims: base, facing: base[0] === 'idle' ? aimFacing(p.aim) : facing, speed };
}

/** Winding up a spell, or just released one. */
export function isCasting(p: Readonly<PlayerState>, spellOf: RenderView['spellOf']): boolean {
  if (p.castSlot >= 0) return true;
  return SPELL_SLOTS.some((s) => {
    const cd = p[s.cooldown], def = spellOf(p, p[s.spell]);
    return def !== undefined && cd > 0 && cd > def.cooldownTicks - CAST_POSE_TICKS;
  });
}

/** Right for aims in the right half (0 = right, clockwise), else left. */
export function aimFacing(aim: number): 1 | -1 {
  const a = ((aim % AIM_STEPS) + AIM_STEPS) % AIM_STEPS;
  return a < AIM_STEPS / 4 || a > (AIM_STEPS * 3) / 4 ? 1 : -1;
}
