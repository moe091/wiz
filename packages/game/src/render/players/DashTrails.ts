import Phaser from 'phaser';
import type { PlayerState } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { toPx, vivid } from '../draw.js';
import { rayTexture } from '../textures.js';
import { isDead, playerColor, type PlayerBodies } from './PlayerBodies.js';

/** Just behind the players (10), over the level and its darkness. */
const DEPTH = 9;
/** px of path between rays of the aurora, and between after-images. */
const SPACING = { ray: 5, ghost: 42 };
const LIFE_MS = { ray: 500, ghost: 300 };
const RAY = { width: 36, height: 64, alpha: 0.33 };
/** How far the colour strays from the player's own along the ribbon, as a fraction of the colour wheel. */
const HUE_SWING = 0.05;
/** Moved further than this (px) in a frame: a teleport, not a dash. */
const MAX_STEP = 150;

interface Ray {
  readonly image: Phaser.GameObjects.Image;
  /** Where it was left, and the direction (unit) its light rises in. */
  x: number;
  y: number;
  nx: number;
  ny: number;
  phase: number;
  age: number;
}

interface Track {
  x: number;
  y: number;
  /** px dashed so far, over all dashes: spaces rays and ghosts evenly, and moves the colour along. */
  flown: number;
}

/**
 * What a dash leaves behind: an aurora along its path in the player's
 * colours, and a few after-images. Read from the players' state, so it works
 * the same for everybody.
 */
export class DashTrails {
  private readonly tracks = new Map<number, Track>();
  private live: Ray[] = [];
  private readonly spare: Ray[] = [];

  constructor(private readonly scene: Phaser.Scene, private readonly bodies: PlayerBodies) {}

  /** Call after the bodies have been updated. */
  update(view: RenderView, frameMs: number, timeMs: number): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const [id, { x, y, state }] of view.players) {
      const cx = x + w / 2, cy = y + h / 2;
      let t = this.tracks.get(id);
      if (!t) this.tracks.set(id, (t = { x: cx, y: cy, flown: 0 }));
      const dx = cx - t.x, dy = cy - t.y, step = Math.hypot(dx, dy);
      if (state.dashTicks > 0 && !isDead(state) && step > 0 && step < MAX_STEP) this.leave(state, t, dx, dy, step);
      t.x = cx;
      t.y = cy;
    }
    for (const id of this.tracks.keys()) if (!view.players.has(id)) this.tracks.delete(id);
    this.animate(frameMs, timeMs);
  }

  private leave(player: Readonly<PlayerState>, t: Track, dx: number, dy: number, step: number): void {
    const color = playerColor(player), ux = dx / step, uy = dy / step;
    // Rays stand across the path, rising upwards; to the side when dashing straight up or down.
    const up = ux < 0 || (ux === 0 && uy > 0) ? -1 : 1, nx = uy * up, ny = -ux * up;
    for (let d = SPACING.ray - (t.flown % SPACING.ray); d <= step; d += SPACING.ray) {
      const along = t.flown + d;
      const ray = this.spare.pop() ?? this.newRay();
      Object.assign(ray, { x: t.x + ux * d, y: t.y + uy * d, nx, ny, phase: along / 38, age: 0 });
      ray.image.setTint(vivid(color, HUE_SWING * Math.sin(along / 60))).setRotation(Math.atan2(nx, -ny)).setVisible(true);
      this.live.push(ray);
    }
    if (Math.floor(t.flown / SPACING.ghost) !== Math.floor((t.flown + step) / SPACING.ghost)) this.leaveGhost(player.id, vivid(color));
    t.flown += step;
  }

  private leaveGhost(id: number, color: number): void {
    const ghost = this.bodies.copy(id);
    if (!ghost) return;
    ghost.setTintMode(Phaser.TintModes.FILL).setTint(color).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.41).setDepth(DEPTH);
    this.scene.tweens.add({ targets: ghost, alpha: 0, duration: LIFE_MS.ghost, ease: 'Quad.easeOut', onComplete: () => ghost.destroy() });
  }

  private newRay(): Ray {
    const image = this.scene.add.image(0, 0, rayTexture(this.scene)).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH).setOrigin(0.5, 0.66);
    return { image, x: 0, y: 0, nx: 0, ny: -1, phase: 0, age: 0 };
  }

  /** Rays shimmer, sway and stretch upwards while they fade. */
  private animate(frameMs: number, timeMs: number): void {
    this.live = this.live.filter((r) => {
      r.age += frameMs;
      const t = r.age / LIFE_MS.ray;
      if (t >= 1) {
        r.image.setVisible(false);
        this.spare.push(r);
        return false;
      }
      const wave = Math.sin(r.phase + timeMs / 170), ripple = Math.sin(r.phase * 2.7 - timeMs / 110);
      const rise = t * 8 + wave * 6 * Math.min(1, t * 3);
      r.image.setPosition(r.x + r.nx * rise, r.y + r.ny * rise)
        .setDisplaySize(RAY.width, RAY.height * (0.75 + 0.5 * t + 0.14 * ripple))
        .setAlpha(RAY.alpha * Math.pow(1 - t, 1.6) * (0.86 + 0.14 * ripple));
      return true;
    });
  }
}
