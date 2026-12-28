import type Phaser from 'phaser';
import { NO_SIDE, type PlayerState } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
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

/** How cold a slowed player is, 0..1. Thaws at the end. Never shown by their own colour: that is their side's (see Chills). */
export const chill = (p: Readonly<PlayerState>): number => Math.min(1, p.slowTicks / 20);

/** Blinking while spawn-protected: the alpha for this moment. */
export function spawnBlink(p: Readonly<PlayerState>, timeMs: number): number {
  return p.spawnProtect > 0 && Math.floor(timeMs / 80) % 2 === 0 ? 0.35 : 1;
}
