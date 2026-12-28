import Phaser from 'phaser';
import { StatusId, SUBPX, TICK_RATE } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import { rayTexture } from '../textures.js';
import { statusStrength } from './PlayerBodies.js';

/** Behind the players (10). */
const DEPTH = 9;
/** No side's colour: pale wind. */
const WIND = [0xffffff, 0xd6fff0, 0xa8f5dc];
/** Streaks per second and player, at full speed. */
const RATE = 60;
/** px */
const STREAK = { width: 6, length: 64 };
/** px per second from which there is any wind, and from which there is most. */
const SPEED = { from: 40, full: 220 };

/** Streaks of wind behind players who run faster because they were hurt. From state, so the same for everybody. */
export class SpeedTrails {
  private readonly streaks: Phaser.GameObjects.Particles.ParticleEmitter;
  /** Of the streak being left behind, in degrees. */
  private angle = 0;

  constructor(scene: Phaser.Scene) {
    const key = rayTexture(scene), { width, height } = scene.textures.getFrame(key);
    this.streaks = scene.add.particles(0, 0, key, {
      emitting: false, maxAliveParticles: 300, blendMode: Phaser.BlendModes.ADD, color: WIND,
      lifespan: { min: 180, max: 340 }, speed: 0, rotate: { onEmit: () => this.angle },
      scaleX: { start: STREAK.width / width, end: 0 }, scaleY: { start: STREAK.length / height, end: (STREAK.length * 0.5) / height },
      alpha: { start: 0.6, end: 0 },
    }).setDepth(DEPTH);
  }

  update(view: RenderView, frameMs: number): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const pose of view.players.values()) {
      const strength = statusStrength(pose, StatusId.Fleeing);
      if (strength === 0) continue;
      const { vx, vy } = pose.state, speed = (Math.hypot(vx, vy) * TICK_RATE) / SUBPX;
      const often = strength * Phaser.Math.Clamp((speed - SPEED.from) / (SPEED.full - SPEED.from), 0, 1);
      if (Math.random() >= (RATE * often * frameMs) / 1000) continue;
      const ux = vx / Math.hypot(vx, vy), uy = vy / Math.hypot(vx, vy), back = w * (0.4 + Math.random()), across = h * (Math.random() - 0.5) * 0.95;
      this.angle = Phaser.Math.RadToDeg(Math.atan2(uy, ux)) + 90; // the texture points up
      this.streaks.emitParticleAt(pose.x + w / 2 - ux * back - uy * across, pose.y + h / 2 - uy * back + ux * across);
    }
  }
}
