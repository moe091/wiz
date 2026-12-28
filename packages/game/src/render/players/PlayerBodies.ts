import type Phaser from 'phaser';
import { NO_SIDE, statusOf, type PlayerState, type StatusId } from '@wiz/sim';
import type { PlayerPose, RenderView } from '../../core/RenderView.js';
import { sideLook } from '../../core/modes.js';
import { PLAYER_COLORS } from '../draw.js';

/**
 * Draws the players' bodies. Interchangeable: flat debug boxes or animated
 * sprites, chosen once by the world renderer. Health bars and aim are drawn
 * separately (Nameplates), so they look the same whatever the body is.
 */
export interface PlayerBodies {
  update(view: RenderView, timeMs: number): void;
  /** A still copy of a player as last drawn, for the caller to fade and destroy; null if there is nothing to copy. */
  copy(id: number): Phaser.GameObjects.Image | null;
  /** Height above the feet (px) that the body covers, so bars can sit above it. */
  readonly height: number;
}

/** A player's colour: their side's, or one of their own. */
export const playerColor = ({ id, side }: Readonly<PlayerState>): number =>
  side === NO_SIDE ? PLAYER_COLORS[id % PLAYER_COLORS.length]! : sideLook(side).color;

export const isDead = (p: Readonly<PlayerState>): boolean => p.respawnTicks > 0;

/** Ticks over which a status fades from view at its end. */
const FADE = 20;

/**
 * How much of a status shows on a player, 0..1. It fades at the end. Drawn
 * around them, never as a tint: their own colour is their side's.
 */
export function statusStrength({ state, tick }: PlayerPose, id: StatusId): number {
  const s = isDead(state) ? undefined : statusOf(state, id);
  return s ? Math.max(0, Math.min(1, (s.until - tick) / FADE)) : 0;
}

/** Blinking while spawn-protected: the alpha for this moment. */
export function spawnBlink(p: Readonly<PlayerState>, timeMs: number): number {
  return p.spawnProtect > 0 && Math.floor(timeMs / 80) % 2 === 0 ? 0.35 : 1;
}
