import Phaser from 'phaser';
import type { FieldPose, RenderView } from '../../core/RenderView.js';
import type { Fire } from '../Fire.js';
import { spellLook } from '../spellLooks.js';
import { glowTexture, sparkTexture, streakTexture } from '../textures.js';
import { FieldParticles, SURGE, anyOrbit, between, clamp01, sparksOff, type Stream } from './FieldParticles.js';
import type { Path } from './StreamParticle.js';
import { Threads } from './Threads.js';

/** Players are drawn at 10: the haze is behind them, so that they stay easy to see in it. */
const DEPTH = { behind: 9, front: 11 };

const STREAMS: readonly Stream[] = [
  // Haze that fills the shape.
  { texture: glowTexture, depth: DEPTH.behind, rate: [2.6, 4.5], speed: [170, 380], size: [14, 60], alpha: 0.34, colors: [3, 5] },
  // Streaks shooting through it.
  { texture: streakTexture, depth: DEPTH.behind, rate: [3.2, 7], speed: [380, 760], size: [20, 54], alpha: 0.72, colors: [2, 5] },
  // Bright grains.
  { texture: sparkTexture, depth: DEPTH.front, rate: [0.7, 1.8], speed: [260, 620], size: [4, 6.5], alpha: 0.9, colors: [1, 4] },
];
/** Longest life of a particle (ms), so that little is left when it is called off. */
const MAX_LIFE = 380;
/** Particles go this much past the edge, and are gone by then: they fade over the last part of their way. */
const PAST = 1.06;
/** Radians per second that the stream turns by, at the tip and at the far end: a wider circle takes longer. */
const SPIN = [17, 8] as const;
/** Ticks for the light to go out. */
const FADE = 9;
/** Energy drawn to the tip as it begins: for so many ticks, from so far (px), particles per second. */
const GATHER = { ticks: 9, from: 58, rate: 170 };
/** What is left hanging when it is called off: particles per px of length, and how long they last (s). */
const REMAINS = { count: 0.3, life: 0.45, speed: 45 };
/** Before the blast it swells to this much more light and particles. */
const CHARGE = 2.2;
/** The blast: particles per px of length, by stream, and px/s. */
const BLAST = { count: [0.22, 0.95, 0.22], speed: [450, 1100], ms: 330 } as const;

interface Cone {
  pose: FieldPose;
  /** Ticks since it left the state. */
  gone: number;
  /** The last pulse there have been sparks for. */
  pulse: number;
  /** It ended, one way or the other, and that has been shown. */
  ended: boolean;
  /** Around it, and right at the tip. */
  readonly light: Phaser.GameObjects.Image;
  readonly tip: Phaser.GameObjects.Image;
}

/**
 * Channeled cones: energy spiralling out of a point, surging with every
 * pulse, with sparks off everybody it hurts. It has no outline; the particles
 * fill just what the spell hurts at that moment (RenderView.fields) and fade
 * right past its edge. It ends in a blast, or falls apart when called off.
 * Read from state and never from events, so that it suits what is on screen.
 */
export class ConeRenderer {
  private readonly cones = new Map<string, Cone>();
  private readonly particles: FieldParticles;
  private readonly threads: Threads;

  constructor(private readonly scene: Phaser.Scene, private readonly fire: Fire) {
    this.particles = new FieldParticles(scene, STREAMS);
    this.threads = new Threads(scene, DEPTH.front);
  }

  update(view: RenderView, frameMs: number, timeMs: number): void {
    this.threads.clear();
    for (const c of this.cones.values()) c.gone += (frameMs * 60) / 1000;
    for (const pose of view.fields) {
      if (pose.shape !== 'cone') continue;
      const c = this.cones.get(pose.key);
      if (c) Object.assign(c, { pose, gone: 0 });
      else this.cones.set(pose.key, this.create(pose));
    }
    for (const [key, c] of this.cones) {
      if (c.gone < FADE) {
        this.glow(c, timeMs);
        if (c.gone === 0) this.live(c, view, frameMs, timeMs);
        else if (!c.ended) this.fallApart(c);
        continue;
      }
      c.light.destroy();
      c.tip.destroy();
      this.cones.delete(key);
    }
  }

  private create(pose: FieldPose): Cone {
    const { core, light } = spellLook(pose.spell);
    const image = (tint: number, depth: number): Phaser.GameObjects.Image =>
      this.scene.add.image(pose.x, pose.y, glowTexture(this.scene)).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDepth(depth);
    return { pose, gone: 0, pulse: pose.pulse, ended: false, light: image(light.color, DEPTH.behind), tip: image(core, DEPTH.front) };
  }

  private live(c: Cone, view: RenderView, frameMs: number, timeMs: number): void {
    const { pose } = c;
    if (pose.burstIn !== null && pose.burstIn <= 0) {
      if (!c.ended) this.blast(c);
      return;
    }
    if (pose.pulse === 0 && pose.sincePulse < GATHER.ticks) this.gather(pose, frameMs);
    this.stream(pose, frameMs);
    if (pose.burstIn === null) this.threads.draw(pose, view, timeMs);
    if (pose.pulse > c.pulse && pose.burstIn === null) sparksOff(this.fire, pose, view);
    c.pulse = pose.pulse;
  }

  private emit(pose: FieldPose, stream: number, along: number, path: Path): void {
    this.particles.emit(pose.spell, stream, along, { ...pose, end: Infinity }, path);
  }

  private gather(pose: FieldPose, frameMs: number): void {
    for (let n = Math.floor((GATHER.rate * frameMs) / 1000 + Math.random()); n > 0; n--) {
      const angle = Math.random() * Math.PI * 2, life = 0.09 + Math.random() * 0.07;
      // On its way back to the tip: a cone without any width.
      this.particles.emit(pose.spell, 1, 0.3, { x: pose.x, y: pose.y, dirX: Math.cos(angle), dirY: Math.sin(angle), end: Infinity }, { slope: 0, from: GATHER.from, speed: -GATHER.from / life, orbit: 0, phase: 0, spin: 0, life });
    }
  }

  /** What was in it hangs in the air for a moment. */
  private fallApart(c: Cone): void {
    c.ended = true;
    const { pose } = c, slope = slopeOf(pose);
    for (let n = Math.round(REMAINS.count * pose.reach); n > 0; n--) {
      const from = pose.reach * Math.sqrt(Math.random()) * 0.9;
      this.emit(pose, 2, from / pose.length, { slope, from, speed: REMAINS.speed * Math.random(), ...anyOrbit(), spin: (Math.random() - 0.5) * 3, life: REMAINS.life * (0.4 + 0.6 * Math.random()) });
    }
  }

  /** Everything flies out of it at once. */
  private blast(c: Cone): void {
    c.ended = true;
    const { pose } = c, { x, y, dirX, dirY, reach, length } = pose, slope = slopeOf(pose), { core, glow } = spellLook(pose.spell);
    BLAST.count.forEach((count, i) => {
      for (let n = Math.round(count * reach); n > 0; n--) {
        const from = reach * Math.sqrt(Math.random()) * 0.8, speed = between(BLAST.speed, Math.random());
        this.emit(pose, i, Math.max(0.5, from / length), { slope, from, speed, ...anyOrbit(), spin: 2, life: (reach * PAST - from) / speed + 0.05 });
      }
    });
    const flash = (tint: number, at: number, from: number, to: number, alpha: number, ms: number): void => {
      const image = this.scene.add.image(x + dirX * reach * at, y + dirY * reach * at, glowTexture(this.scene)).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.behind).setAlpha(alpha).setDisplaySize(from, from);
      const scale = to / image.width;
      this.scene.tweens.add({ targets: image, scaleX: scale, scaleY: scale, duration: ms * 0.6, ease: 'Cubic.easeOut' });
      this.scene.tweens.add({ targets: image, alpha: 0, duration: ms, ease: 'Quad.easeIn', onComplete: () => image.destroy() });
    };
    flash(glow, 0.62, reach * 0.6, reach * 1.9, 0.75, BLAST.ms);
    flash(core, 0.6, reach * 0.3, reach * 1.1, 0.32, BLAST.ms * 0.6);
  }

  private glow({ pose, gone, ended, light, tip }: Cone, timeMs: number): void {
    const { x, y, dirX, dirY, reach, burstIn } = pose, surge = surgeOf(pose);
    const strength = (1 - gone / FADE) * (ended && burstIn !== null ? clamp01(1 + burstIn / FADE) : 1);
    light.setPosition(x + dirX * reach * 0.6, y + dirY * reach * 0.6).setDisplaySize(reach * 2.2, reach * 2.2)
      .setAlpha(strength * spellLook(pose.spell).light.alpha * (0.55 + 0.5 * surge));
    const size = 26 + 5 * Math.sin(timeMs / 40) + 16 * surge;
    tip.setDisplaySize(size, size).setAlpha(strength);
  }

  /** This frame's particles, spread over what is filled so far and all flying away from the tip. */
  private stream(pose: FieldPose, frameMs: number): void {
    const { reach, length, growth } = pose;
    if (reach < 1) return;
    const slope = slopeOf(pose), surge = surgeOf(pose);
    STREAMS.forEach((s, i) => {
      for (let n = Math.floor((between(s.rate, surge) * reach * frameMs) / 1000 + Math.random()); n > 0; n--) {
        const from = reach * Math.random() ** 1.5 * 0.85;
        // While it grows nothing gets ahead of its front.
        const speed = growth > 0 ? growth * (0.75 + 0.25 * Math.random()) : between(s.speed, Math.random());
        const life = Math.min(MAX_LIFE / 1000, (length * PAST - from) / speed);
        this.emit(pose, i, from / length, { slope, from, speed, ...anyOrbit(), spin: between(SPIN, from / length), life });
      }
    });
  }
}

/** Half the width per px of length. */
const slopeOf = (pose: FieldPose): number => pose.width / 2 / Math.max(1, pose.reach);

/** 1 right at a pulse, going down to 0; far above that just before the blast. */
const surgeOf = ({ burstIn, sincePulse }: FieldPose): number => (burstIn === null ? clamp01(1 - sincePulse / SURGE) : CHARGE * clamp01(1 - burstIn / 14));
