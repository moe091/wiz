import Phaser from 'phaser';

/** What particles fly along. px and unit vectors; particles follow changes to it. */
export interface Track {
  readonly x: number;
  readonly y: number;
  readonly dirX: number;
  readonly dirY: number;
  /** Nothing is shown further along than this: there may be a wall. */
  readonly end: number;
}

/** How one goes along it. px, seconds and radians. */
export interface Path {
  /** Half the width of the stream where it begins, and how much is added per px. */
  readonly base?: number;
  readonly slope: number;
  /** Where it starts, and px/s along it. */
  readonly from: number;
  readonly speed: number;
  /** How far out it circles (0: on the axis, 1: on the edge), from where, and how fast. */
  readonly orbit: number;
  readonly phase: number;
  readonly spin: number;
  readonly life: number;
}

/** Spirals around an axis, seen from the side, and never leaves the stream sideways. */
export class StreamParticle extends Phaser.GameObjects.Particles.Particle {
  private track: Track | null = null;
  private path: Path | null = null;

  launch(track: Track, path: Path): void {
    this.track = track;
    this.path = path;
    this.life = this.lifeCurrent = path.life * 1000;
    this.place(0);
  }

  override update(delta: number, step: number, processors: Phaser.GameObjects.Particles.ParticleProcessor[]): boolean {
    const over = super.update(delta, step, processors);
    this.place((this.life - this.lifeCurrent) / 1000);
    return over;
  }

  private place(t: number): void {
    if (!this.track || !this.path) return;
    const { x, y, dirX, dirY, end } = this.track, { base = 0, slope, from, speed, orbit, phase, spin } = this.path;
    const along = from + speed * t, turn = phase + spin * t, wide = (base + slope * along) * orbit, across = wide * Math.sin(turn);
    if (along > end) this.alpha = 0;
    this.x = x + dirX * along - dirY * across;
    this.y = y + dirY * along + dirX * across;
    this.rotation = Math.atan2(dirY, dirX) + Math.atan2(speed * slope * orbit * Math.sin(turn) + wide * spin * Math.cos(turn), speed);
  }
}
