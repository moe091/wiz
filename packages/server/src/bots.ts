import { AIM_STEPS, Button, FIREBALL, NEUTRAL_INPUT, SUBPX, type InputFrame, type PlayerConfig, type PlayerState } from '@wiz/sim';
import type { Bot } from './Lobby.js';

/** What a bot knows, in px and px/tick. */
export interface BotSense {
  readonly self: {
    /** Where its spells come from. */
    readonly x: number;
    readonly y: number;
    /** 0..1 */
    readonly mana: number;
    readonly canDash: boolean;
  };
  /** The centre of the nearest opponent that can be hurt, or null. */
  readonly target: { readonly x: number; readonly y: number; readonly vx: number; readonly vy: number } | null;
}

/** Player `id`'s view of the others; null while it is dead or gone. */
export function senseFor(players: Iterable<Readonly<PlayerState>>, id: number, cfg: PlayerConfig): BotSense | null {
  const all = [...players], me = all.find((p) => p.id === id);
  if (!me || me.respawnTicks > 0) return null;
  const x = (me.x + cfg.width / 2) / SUBPX, y = (me.y + cfg.height / 3) / SUBPX;
  let target: BotSense['target'] = null, nearest = Infinity;
  for (const p of all) {
    if (p.id === id || p.respawnTicks > 0 || p.spawnProtect > 0) continue;
    const t = { x: (p.x + cfg.width / 2) / SUBPX, y: (p.y + cfg.height / 2) / SUBPX, vx: p.vx / SUBPX, vy: p.vy / SUBPX };
    const d = Math.hypot(t.x - x, t.y - y);
    if (d < nearest) [nearest, target] = [d, t];
  }
  return { self: { x, y, mana: me.mana / cfg.maxMana, canDash: me.dashCooldown === 0 }, target };
}

/** Keeps roughly this far from its target (px): close enough to trade shots, far enough to dodge. */
const NEAR = 140, FAR = 380;
/** Doesn't shoot further than this (px). */
const RANGE = 700;
/** Aim error, either side (~8 degrees). */
const SPREAD = Math.round(AIM_STEPS / 45);
/** Longest attempt (ticks) at getting over something in the way before trying the other direction. */
const CLIMB = 110;

/**
 * Plays a simple opponent: keeps its distance, hops, dashes, flies up to
 * targets above it, climbs out of pits and leads its shots. Knows nothing
 * about the level; it notices walls by not getting anywhere. The same inputs
 * always give the same outputs for a given seed.
 */
export class BotBrain {
  private dir = 1;
  /** Ticks until it reconsiders where to go. */
  private thinkIn = 0;
  /** Ticks left holding jump. After a jump it levitates while held. */
  private hop = 0;
  private climb = 0;
  private climbX = 0;
  private blocked = 0;
  private lastX = NaN;
  private castIn = 60;
  private dashIn = 90;

  constructor(private seed: number, private readonly shoot = true) {}

  decide(sense: BotSense | null): InputFrame {
    if (!sense) {
      this.climb = this.hop = this.blocked = 0;
      return NEUTRAL_INPUT;
    }
    const { self, target } = sense;
    const buttons = this.move(self, target) | (this.dir > 0 ? Button.Right : Button.Left);
    this.lastX = self.x;

    if (!target) return { ...NEUTRAL_INPUT, buttons, aim: this.dir > 0 ? 0 : AIM_STEPS / 2 };
    let aim = aimAt(target.x - self.x, target.y - self.y, target.vx, target.vy);
    const near = Math.hypot(target.x - self.x, target.y - self.y) < RANGE;
    if (--this.castIn > 0 || !near || !this.shoot) return { ...NEUTRAL_INPUT, buttons, aim };
    this.castIn = 40 + this.rand(60);
    aim = (aim + this.rand(2 * SPREAD + 1) - SPREAD + AIM_STEPS) % AIM_STEPS;
    return { ...NEUTRAL_INPUT, buttons: buttons | Button.Cast1, aim };
  }

  private move(self: BotSense['self'], target: BotSense['target']): number {
    this.blocked = Math.abs(self.x - this.lastX) < 0.3 ? this.blocked + 1 : 0;
    if (this.climb === 0 && this.blocked > 6) {
      this.climb = CLIMB;
      this.climbX = self.x;
      this.hop = 0;
      return 0; // lets go of jump, so the next press counts
    }
    if (this.climb > 0) {
      this.climb--;
      if (Math.abs(self.x - this.climbX) > 30) {
        this.climb = 0; // over it
      } else if (this.climb === 0) {
        this.dir = -this.dir;
        this.thinkIn = 60 + this.rand(60);
      }
      return Button.Jump | Button.Up | (self.canDash && this.climb < CLIMB - 12 ? Button.Dash : 0);
    }

    const dx = target ? target.x - self.x : 0, above = target !== null && target.y < self.y - 80;
    if (--this.thinkIn <= 0) {
      this.thinkIn = 20 + this.rand(60);
      if (Math.abs(dx) > FAR) this.dir = Math.sign(dx);
      else if (target && Math.abs(dx) < NEAR && !above) this.dir = -Math.sign(dx) || 1;
      else if (this.rand(3) === 0) this.dir = -this.dir;
    }
    if (--this.hop < -10 && this.rand(above ? 12 : 35) === 0) this.hop = above && self.mana > 0.4 ? 50 + this.rand(40) : 4 + this.rand(20);
    let buttons = this.hop > 0 ? Button.Jump : 0;
    if (--this.dashIn <= 0 && self.canDash) {
      this.dashIn = 60 + this.rand(200);
      buttons |= Button.Dash | (above || this.rand(3) === 0 ? Button.Up : 0);
    }
    return buttons;
  }

  /** Integer in [0, n). mulberry32. */
  private rand(n: number): number {
    this.seed = (this.seed + 0x6d2b79f5) | 0;
    let t = Math.imul(this.seed ^ (this.seed >>> 15), this.seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  }
}

/** The angle for a fireball at something (dx, dy) px away moving at (vx, vy), allowing for its flight time and drop. */
function aimAt(dx: number, dy: number, vx: number, vy: number): number {
  const t = (Math.hypot(dx, dy) * SUBPX) / FIREBALL.speed, drop = (FIREBALL.gravity / SUBPX / 2) * t * t;
  const a = Math.atan2(dy + vy * t * 0.5 - drop, dx + vx * t * 0.8); // people change their minds: don't lead fully
  return (Math.round((a / (2 * Math.PI)) * AIM_STEPS) + AIM_STEPS) % AIM_STEPS;
}

/** A server-side opponent. */
export function fighterBot(seed: number): Bot {
  const brain = new BotBrain(seed);
  return (sim, id) => brain.decide(senseFor(sim.state.players, id, sim.config.player));
}
