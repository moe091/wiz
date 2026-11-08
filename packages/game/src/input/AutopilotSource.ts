import { AIM_STEPS, Button, type InputFrame } from '@wiz/sim';
import type { InputSource } from './InputSource.js';

/** World positions in pixels: this player's hand and the nearest live opponent's centre (null if none). */
export interface AutopilotSense {
  readonly self: { readonly x: number; readonly y: number };
  readonly target: { readonly x: number; readonly y: number } | null;
}

export interface AutopilotOptions {
  /** Throw fireballs at the nearest opponent. Default true. */
  readonly shoot?: boolean;
  /** Supplied by the render layer, like mouse aim's origin; null while unknown. */
  readonly sense?: () => AutopilotSense | null;
  readonly seed?: number;
}

/** Keeps roughly this far from its target (px): close enough to trade shots, far enough to dodge. */
const NEAR = 140, FAR = 420;
/** Aim error, either side (AIM_STEPS units, ~12 degrees). */
const SPREAD = AIM_STEPS / 30;

/**
 * A pretend player for netcode testing: runs about, jumps, dashes, levitates
 * and throws fireballs roughly at the nearest opponent. Not an AI, just
 * enough motion to practise hitting and dodging against over a real
 * connection. Produces ordinary InputFrames, so it goes through exactly the
 * same prediction and server path as a human.
 */
export class AutopilotSource implements InputSource {
  private rng: number;
  private dir = 1;
  private dirTicks = 0;
  private jumpTicks = 0;
  private levTicks = 0;
  private castIn = 60;
  private dashIn = 120;
  private stuckTicks = 0;
  private lastX = NaN;
  private aim = 0;

  constructor(private readonly opts: AutopilotOptions = {}) {
    this.rng = (opts.seed ?? Date.now()) | 0;
  }

  sample(): InputFrame {
    const sense = this.opts.sense?.() ?? null;
    const self = sense?.self, target = sense?.target ?? null;

    // Direction: keep a middle distance from the target, wander when in range, turn around at walls.
    if (--this.dirTicks <= 0) {
      this.dirTicks = 20 + this.rand(70);
      const dx = self && target ? target.x - self.x : 0;
      if (Math.abs(dx) > FAR) this.dir = Math.sign(dx);
      else if (target && Math.abs(dx) < NEAR) this.dir = -Math.sign(dx) || 1;
      else if (this.rand(3) === 0) this.dir = -this.dir;
    }
    if (self) {
      this.stuckTicks = Math.abs(self.x - this.lastX) < 0.5 ? this.stuckTicks + 1 : 0;
      this.lastX = self.x;
      if (this.stuckTicks > 12) {
        this.dir = -this.dir;
        this.dirTicks = 30 + this.rand(30);
        this.stuckTicks = 0;
        this.jumpTicks = 14;
      }
    }
    let buttons = this.dir > 0 ? Button.Right : Button.Left;

    // Jumps of random height, the odd dash, and now and then a levitation climb.
    if (this.jumpTicks <= 0 && this.rand(40) === 0) this.jumpTicks = 4 + this.rand(14);
    if (this.jumpTicks-- > 0) buttons |= Button.Jump;
    if (--this.dashIn <= 0) {
      this.dashIn = 90 + this.rand(180);
      buttons |= Button.Dash;
    }
    if (this.levTicks <= 0 && this.rand(300) === 0) this.levTicks = 30 + this.rand(60);
    if (this.levTicks-- > 0) buttons |= Button.Levitate | (this.levTicks % 40 < 25 ? Button.Up : 0);

    // Aim at the target (or straight ahead), with some error; fire every second or so.
    if (self && target) {
      const a = Math.round((Math.atan2(target.y - self.y, target.x - self.x) / (2 * Math.PI)) * AIM_STEPS);
      this.aim = a;
    } else {
      this.aim = this.dir > 0 ? 0 : AIM_STEPS / 2;
    }
    let aim = this.aim;
    if ((this.opts.shoot ?? true) && --this.castIn <= 0) {
      this.castIn = 35 + this.rand(70);
      buttons |= Button.Cast1;
      aim += this.rand(2 * SPREAD + 1) - SPREAD;
    }
    return { buttons, aim: ((aim % AIM_STEPS) + AIM_STEPS) % AIM_STEPS, viewDelay: 0 };
  }

  /** Integer in [0, n). mulberry32. */
  private rand(n: number): number {
    this.rng = (this.rng + 0x6d2b79f5) | 0;
    let t = Math.imul(this.rng ^ (this.rng >>> 15), this.rng | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  }
}
