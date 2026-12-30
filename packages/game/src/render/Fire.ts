import Phaser from 'phaser';
import { spellLook, type CastLook } from './spellLooks.js';
import { glowTexture, sparkTexture } from './textures.js';

type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;

/** Over the players (10), under the projectiles themselves (12). */
const DEPTH = 11;
/** One per this many px of path, so a trail is equally dense at any speed and frame rate. */
const SPACING = { flame: 5, ember: 4 };
/** Per spell and kind. Far more than a normal fight needs; stops a pile-up from costing frames. */
const MAX_ALIVE = 1500;

/** What is swept away: px per second, and how long it still lives. */
const SWEEP = { speed: 700, ms: 90 };

/** Shortest and longest life of a particle, in ms. */
interface Life {
  readonly trail: readonly [number, number];
  readonly burst: readonly [number, number];
}

interface Emitters {
  readonly flames: Emitter;
  readonly embers: Emitter;
}

const PLAIN: CastLook = { scale: 1, glow: 1, charged: false };

/**
 * Particles in a spell's colours: soft flames that die quickly and
 * pinpoint embers that drift and cool down. Purely visual, so random.
 */
export class Fire {
  /** By spell and how it is drawn. */
  private readonly known = new Map<string, Emitters>();
  /** Radius that the particles being emitted fly out to, or 0 when they are left behind in a trail. */
  private reach = 0;

  constructor(private readonly scene: Phaser.Scene) {}

  /**
   * Leaves fire along a stretch of a projectile's path.
   * @param from how far the projectile had come (px) at x0, y0
   */
  trail(spell: number, x0: number, y0: number, x1: number, y1: number, from: number, cast = PLAIN): void {
    const { flames, embers } = this.emitters(spell, cast);
    const length = Math.hypot(x1 - x0, y1 - y0);
    this.reach = 0;
    for (const [emitter, gap, spread] of [[flames, SPACING.flame, 3], [embers, SPACING.ember, 8]] as const) {
      for (let d = gap - (from % gap); d <= length; d += gap) {
        const t = d / length;
        emitter.emitParticleAt(x0 + (x1 - x0) * t + jitter(spread), y0 + (y1 - y0) * t + jitter(spread), 1);
      }
    }
  }

  /** A few embers left hanging around a point. */
  sparks(spell: number, x: number, y: number, count: number, spread: number): void {
    const { embers } = this.emitters(spell);
    this.reach = 0;
    for (let i = 0; i < count; i++) embers.emitParticleAt(x + jitter(spread), y + jitter(spread), 1);
  }

  /** Fire flying out to at most `radius` px. */
  burst(spell: number, x: number, y: number, radius: number, flameCount: number, emberCount: number, cast = PLAIN): void {
    const { flames, embers } = this.emitters(spell, cast);
    this.reach = radius;
    flames.emitParticleAt(x, y, flameCount);
    embers.emitParticleAt(x, y, emberCount);
  }

  /** Everything of a spell's within `radius` px of a point flies off, away from (fromX, fromY), and is gone at once. */
  sweep(spell: number, x: number, y: number, radius: number, fromX: number, fromY: number): void {
    for (const [key, { flames, embers }] of this.known) {
      if (!key.startsWith(`${spell}:`)) continue;
      for (const emitter of [flames, embers]) {
        emitter.forEachAlive((p) => {
          if (Math.hypot(p.x - x, p.y - y) > radius) return;
          const dx = p.x - fromX, dy = p.y - fromY, d = Math.hypot(dx, dy) || 1;
          p.velocityX = (dx / d) * SWEEP.speed;
          p.velocityY = (dy / d) * SWEEP.speed;
          p.lifeCurrent = Math.min(p.lifeCurrent, SWEEP.ms);
        }, this);
      }
    }
  }

  private emitters(spell: number, cast = PLAIN): Emitters {
    const key = `${spell}:${cast.scale}:${cast.glow}:${cast.charged}`;
    let e = this.known.get(key);
    if (!e) this.known.set(key, (e = this.create(spell, cast)));
    return e;
  }

  private create(spell: number, cast: CastLook): Emitters {
    const size = Math.sqrt(cast.scale); // particles are small already
    const colors = [...spellLook(spell, cast.charged).fire];
    const make = (texture: string, maxSize: number, life: Life, drift: number, rise: number): Emitter => {
      const px = this.scene.textures.getFrame(texture).width;
      return this.scene.add.particles(0, 0, texture, {
        emitting: false,
        maxAliveParticles: MAX_ALIVE,
        blendMode: Phaser.BlendModes.ADD,
        color: colors,
        lifespan: () => Phaser.Math.Between(...(this.reach ? life.burst : life.trail)),
        speed: (p?: Phaser.GameObjects.Particles.Particle) =>
          this.reach ? (this.reach * Phaser.Math.FloatBetween(0.25, 1)) / (p!.life / 1000) : Math.random() * drift,
        scale: { start: (maxSize * size) / px, end: 0, random: true },
        alpha: { start: cast.glow, end: 0, ease: 'Quad.easeIn' },
        gravityY: rise,
      }).setDepth(DEPTH);
    };
    return {
      flames: make(glowTexture(this.scene), 46, { trail: [160, 320], burst: [230, 480] }, 20, -60),
      embers: make(sparkTexture(this.scene), 12, { trail: [450, 1200], burst: [350, 800] }, 45, -35),
    };
  }
}

const jitter = (by: number): number => (Math.random() * 2 - 1) * by;
