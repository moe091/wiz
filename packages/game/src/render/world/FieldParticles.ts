import Phaser from 'phaser';
import type { FieldPose, RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import type { Fire } from '../Fire.js';
import { spellLook } from '../spellLooks.js';
import { StreamParticle, type Path, type Track } from './StreamParticle.js';

type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;

/** One sort of particle in a stream of energy. */
export interface Stream {
  readonly texture: (scene: Phaser.Scene) => string;
  readonly depth: number;
  /** Per second and per px of length, between pulses and right at one. */
  readonly rate: readonly [number, number];
  /** px/s. */
  readonly speed: readonly [number, number];
  /** Size where the stream begins and at its far end (px). */
  readonly size: readonly [number, number];
  readonly alpha: number;
  /** Which of the look's fire colours it goes through. */
  readonly colors: readonly [number, number];
}

/** A pulse is felt for this long (ticks). */
export const SURGE = 7;
/** Particles fade over this last part of their life. */
const FADES = 0.2;

export const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
export const between = ([a, b]: readonly [number, number], t: number): number => a + (b - a) * t;
/** Somewhere in a stream, evenly spread. */
export const anyOrbit = (): { orbit: number; phase: number } => ({ orbit: Math.sqrt(Math.random()) * 0.97, phase: Math.random() * Math.PI * 2 });

/** The particles that fields are made of, in the colours of their spell. */
export class FieldParticles {
  /** By spell, one for each stream. */
  private readonly emitters = new Map<number, readonly Emitter[]>();
  /** How far along the particle being emitted appears (0..1). */
  private along = 0;

  constructor(private readonly scene: Phaser.Scene, private readonly streams: readonly Stream[]) {}

  /**
   * @param stream index into the streams
   * @param along how far along it is by its size (0..1)
   */
  emit(spell: number, stream: number, along: number, track: Track, path: Path): void {
    this.along = along;
    const p = this.of(spell)[stream]!.emitParticleAt(track.x, track.y, 1) as StreamParticle | undefined; // none: too many already
    p?.launch(track, path);
  }

  private of(spell: number): readonly Emitter[] {
    let list = this.emitters.get(spell);
    if (!list) this.emitters.set(spell, (list = this.streams.map((s) => this.create(spell, s))));
    return list;
  }

  private create(spell: number, s: Stream): Emitter {
    const key = s.texture(this.scene), px = this.scene.textures.getFrame(key).width;
    return this.scene.add.particles(0, 0, key, {
      emitting: false, maxAliveParticles: 1200, blendMode: Phaser.BlendModes.ADD, color: spellLook(spell).fire.slice(...s.colors),
      particleClass: StreamParticle as unknown as typeof Phaser.GameObjects.Particles.Particle, speed: 0, lifespan: 1000, // the rest is its path
      scale: { onEmit: () => between(s.size, this.along) / px, onUpdate: (_p, _k, t, size) => Math.max(size, (s.size[1] * t) / px) },
      alpha: { onEmit: () => 0, onUpdate: (_p, _k, t) => s.alpha * clamp01(0.3 + t / 0.08) * clamp01((1 - t) / FADES) },
    }).setDepth(s.depth);
  }
}

/** Sparks off everybody a field just hurt, the more the longer they have been in it. */
export function sparksOff(fire: Fire, pose: FieldPose, view: RenderView): void {
  const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
  for (const { id, inARow } of pose.hurt) {
    const p = view.players.get(id);
    if (p) fire.burst(pose.spell, p.x + w / 2, p.y + h / 2, 34 + 7 * inARow, 1 + inARow, 6 + 4 * inARow);
  }
}
