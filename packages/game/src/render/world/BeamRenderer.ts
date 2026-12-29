import Phaser from 'phaser';
import type { FieldPose, RenderView } from '../../core/RenderView.js';
import type { Fire } from '../Fire.js';
import { spellLook } from '../spellLooks.js';
import { beamTexture, glowTexture, sparkTexture, streakTexture } from '../textures.js';
import { FieldParticles, SURGE, anyOrbit, between, clamp01, sparksOff, type Stream } from './FieldParticles.js';
import { Threads } from './Threads.js';

/** Players are drawn at 10: the beam is behind them, so that they stay easy to see in it. */
const DEPTH = { behind: 9, front: 11 };

const STREAMS: readonly Stream[] = [
  // Streaks winding around the core.
  { texture: streakTexture, depth: DEPTH.behind, rate: [0.9, 1.9], speed: [900, 1700], size: [34, 62], alpha: 0.75, colors: [1, 4] },
  // Bright grains.
  { texture: sparkTexture, depth: DEPTH.front, rate: [0.16, 0.4], speed: [600, 1300], size: [4, 6], alpha: 0.9, colors: [1, 4] },
];
/** Longest life of a particle (s). */
const MAX_LIFE = 0.3;
/** Radians per second. */
const SPIN = 13;
/** The glow around it, its body and its hot core: how wide next to what hurts, and how strong. */
const LAYERS = [{ wide: 2.5, alpha: 0.32 }, { wide: 1.25, alpha: 0.6 }, { wide: 0.5, alpha: 0.85 }] as const;
/** It thins out over this many ticks when it ends. */
const FADE = 8;
/** Where it hits a wall: bursts of sparks per second. */
const IMPACTS = 26;
/** Further than this from where its caster is drawn (px), a thread joins the two: others are shown a little in the past, also when they fall. */
const APART = 12;

/** Particles hold on to it, so that they turn with the beam. */
interface Track { x: number; y: number; dirX: number; dirY: number; end: number }

interface Beam {
  pose: FieldPose;
  /** Ticks since it left the state. */
  gone: number;
  /** The last pulse there have been sparks for. */
  pulse: number;
  readonly track: Track;
  /** One for each of LAYERS. */
  readonly layers: readonly Phaser.GameObjects.Image[];
  /** Where it leaves the caster, and where it ends. */
  readonly muzzle: Phaser.GameObjects.Image;
  readonly end: Phaser.GameObjects.Image;
}

/**
 * Channeled beams: a glowing core with energy winding around it, brighter
 * with every pulse, sparks off everybody it hurts and off the wall it ends
 * at. How far it goes is the simulation's answer (FieldPose.reach), so
 * nothing is drawn behind a wall, nor does it hurt there.
 */
export class BeamRenderer {
  private readonly beams = new Map<string, Beam>();
  private readonly particles: FieldParticles;
  private readonly threads: Threads;

  constructor(private readonly scene: Phaser.Scene, private readonly fire: Fire) {
    this.particles = new FieldParticles(scene, STREAMS);
    this.threads = new Threads(scene, DEPTH.front);
  }

  update(view: RenderView, frameMs: number, timeMs: number): void {
    this.threads.clear();
    for (const b of this.beams.values()) b.gone += (frameMs * 60) / 1000;
    for (const pose of view.fields) {
      if (pose.shape !== 'beam') continue;
      let b = this.beams.get(pose.key);
      if (!b) this.beams.set(pose.key, (b = this.create(pose)));
      b.pose = pose;
      b.gone = 0;
      Object.assign(b.track, { x: pose.x, y: pose.y, dirX: pose.dirX, dirY: pose.dirY, end: pose.reach });
      this.stream(b, frameMs);
      if (pose.pulse > b.pulse) sparksOff(this.fire, pose, view);
      b.pulse = pose.pulse;
      this.threads.draw(pose, view, timeMs, APART);
    }
    for (const [key, b] of this.beams) {
      if (b.gone < FADE) {
        this.draw(b, timeMs);
        continue;
      }
      for (const image of [...b.layers, b.muzzle, b.end]) image.destroy();
      this.beams.delete(key);
    }
  }

  private create(pose: FieldPose): Beam {
    const { core, glow, light } = spellLook(pose.spell);
    const image = (key: string, tint: number, depth: number): Phaser.GameObjects.Image => this.scene.add.image(pose.x, pose.y, key).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDepth(depth);
    const bar = beamTexture(this.scene), dot = glowTexture(this.scene);
    return {
      pose, gone: 0, pulse: pose.pulse, track: { x: pose.x, y: pose.y, dirX: pose.dirX, dirY: pose.dirY, end: pose.reach },
      layers: [light.color, glow, core].map((tint) => image(bar, tint, DEPTH.behind).setOrigin(0, 0.5)),
      muzzle: image(dot, core, DEPTH.front), end: image(dot, glow, DEPTH.behind),
    };
  }

  private draw({ pose, gone, layers, muzzle, end }: Beam, timeMs: number): void {
    const { x, y, dirX, dirY, reach, width } = pose, left = 1 - gone / FADE, surge = clamp01(1 - pose.sincePulse / SURGE) * left;
    const flicker = 1 + 0.05 * Math.sin(timeMs / 17) + 0.04 * Math.sin(timeMs / 7.3), rotation = Math.atan2(dirY, dirX);
    layers.forEach((image, i) => {
      const { wide, alpha } = LAYERS[i]!;
      image.setPosition(x, y).setRotation(rotation).setAlpha(alpha * left * (0.85 + 0.15 * surge))
        .setDisplaySize(Math.max(1, reach), width * wide * flicker * (0.25 + 0.75 * left) * (1 + 0.18 * surge));
    });
    const size = width * (1.5 + 0.35 * surge) * flicker;
    muzzle.setPosition(x + dirX * 13, y + dirY * 13).setDisplaySize(size, size).setAlpha(0.8 * left);
    end.setPosition(x + dirX * reach, y + dirY * reach).setDisplaySize(size * 2.1, size * 2.1).setAlpha(0.9 * left);
  }

  /** This frame's particles, spread over all of it. */
  private stream({ pose, track }: Beam, frameMs: number): void {
    const { reach, width, spell, sincePulse } = pose, surge = clamp01(1 - sincePulse / SURGE);
    STREAMS.forEach((s, i) => {
      for (let n = Math.floor((between(s.rate, surge) * reach * frameMs) / 1000 + Math.random()); n > 0; n--) {
        const from = reach * Math.random(), speed = between(s.speed, Math.random());
        this.particles.emit(spell, i, Math.random(), track, { base: width * 0.55, slope: 0, from, speed, ...anyOrbit(), spin: SPIN, life: MAX_LIFE * (0.4 + 0.6 * Math.random()) });
      }
    });
    if (pose.blocked && pose.growth === 0 && Math.random() < (IMPACTS * frameMs) / 1000) {
      this.fire.burst(spell, pose.x + pose.dirX * reach, pose.y + pose.dirY * reach, 42, 1, 5);
    }
  }
}
