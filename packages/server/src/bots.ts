import { AIM_STEPS, Button, FIREBALL, ICICLES, NEUTRAL_INPUT, SLAM as SLAM_SPELL, SUBPX, SpellId, isAlly, seconds, slotOf, spellOf, type CompiledMap, type InputFrame, type PlayerConfig, type PlayerState, type ShrineState, type SpellDef } from '@wiz/sim';
import type { Bot } from './Lobby.js';
import { Navigator, navGrid, type Heading } from './navigation.js';

/** What a bot knows, in px and px/tick. */
export interface BotSense {
  readonly self: {
    /** Where its spells come from. */
    readonly x: number;
    readonly y: number;
    /** 0..1 */
    readonly mana: number;
    readonly canDash: boolean;
    /** The button that casts icicles, and the ticks over which they then fall. Null while they aren't equipped, ready and affordable. */
    readonly icicles: { readonly button: number; readonly over: number } | null;
    /** The button that slams, or null while it can't: only in the air. */
    readonly slam?: number | null;
    /** What it stands on, if anything. Drop through a ledge with Down and Jump. */
    readonly ground?: 'solid' | 'ledge' | null;
    /** There is a drop to its left or right. */
    readonly drop?: { readonly left: boolean; readonly right: boolean };
  };
  /** The centre of the nearest opponent that can be hurt, or null. */
  readonly target: { readonly x: number; readonly y: number; readonly vx: number; readonly vy: number } | null;
  /** Something solid is between it and the target. */
  readonly hidden?: boolean;
  /** Following the route matters more than the target, which it still shoots at. */
  readonly must?: boolean;
  /** The way to the target. Without one it goes straight for it. */
  readonly route?: Heading | null;
}

/** Where somebody has to be to slam them: this far below, and this far to the side at most; from how far it steers over them (px). */
const SLAM = { from: 50, to: 380, reach: 45, seek: 110 };
/** px/tick */
const SLAM_SPEED = SLAM_SPELL.speed / SUBPX;

/** Leaves for a shrine this long before it opens. */
const SHRINE_AHEAD = seconds(12);

/** Player `id`'s view of the others; null while it is dead or gone. With a navigator it also knows the way to them, and to a shrine. */
export function senseFor(
  players: Iterable<Readonly<PlayerState>>, id: number, cfg: PlayerConfig,
  spellOf: (p: Readonly<PlayerState>, spell: number) => SpellDef | undefined, nav?: Navigator, shrine: Readonly<ShrineState> | null = null,
): BotSense | null {
  const all = [...players], me = all.find((p) => p.id === id);
  if (!me || me.respawnTicks > 0) return null;
  const x = (me.x + cfg.width / 2) / SUBPX, y = (me.y + cfg.height / 3) / SUBPX;
  const seen = (p: Readonly<PlayerState>): NonNullable<BotSense['target']> =>
    ({ x: (p.x + cfg.width / 2) / SUBPX, y: (p.y + cfg.height / 2) / SUBPX, vx: p.vx / SUBPX, vy: p.vy / SUBPX });
  const slot = slotOf(me, SpellId.Icicles), ice = spellOf(me, SpellId.Icicles);
  const icicles = slot && ice && me[slot.cooldown] === 0 && me.mana >= ice.manaCost ? { button: slot.button, over: ice.drawSpreadTicks } : null;
  const down = slotOf(me, SpellId.Slam), slamDef = spellOf(me, SpellId.Slam);
  const slam = down && slamDef && !me.grounded && me[down.cooldown] === 0 && me.mana >= slamDef.manaCost ? down.button : null;
  const ground = me.grounded ? (nav?.map.solids[me.groundId]?.oneWay ? 'ledge' : 'solid') : null;
  const my = (me.y + cfg.height / 2) / SUBPX;
  const drop = nav && ground ? { left: nav.grid.dropAhead(x, my, -1), right: nav.grid.dropAhead(x, my, 1) } : { left: false, right: false };
  const self = { x, y, mana: me.mana / cfg.maxMana, canDash: me.dashCooldown === 0, icicles, slam, ground, drop } as const;
  const others = all.filter((p) => p.id !== id && !isAlly(me.side, p) && p.respawnTicks === 0 && p.spawnProtect === 0);
  const area = shrine && shrine.opensIn < SHRINE_AHEAD ? nav?.map.shrines[shrine.area] : undefined;
  const plan = nav?.plan(me, others, cfg, area);
  if (plan) return { self, target: plan.target && seen(plan.target), hidden: !plan.visible, route: plan.heading, must: plan.must };
  let target: BotSense['target'] = null, nearest = Infinity;
  for (const p of others) {
    const t = seen(p), d = Math.hypot(t.x - x, t.y - y);
    if (d < nearest) [nearest, target] = [d, t];
  }
  return { self, target };
}

export const BOT_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];
export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = 'medium';
export const isBotDifficulty = (s: unknown): s is BotDifficulty => (BOT_DIFFICULTIES as readonly unknown[]).includes(s);

/** Shortest wait, and how much longer it can randomly get (ticks). */
type Wait = readonly [number, number];

/** What sets one difficulty apart from another. All of them play by the same rules and stats as people. */
interface BotSkill {
  /** Goes by where its target was this long ago (ticks). */
  readonly reaction: number;
  /** Between attacks. */
  readonly attack: Wait;
  /** Between dashes. */
  readonly dash: Wait;
  /** Fireball aim error, up to this many degrees either way. */
  readonly aimError: number;
  /** Share of attacks that are icicles, when those are ready (%). */
  readonly spikes: number;
  /** How often it draws the way its target is going, so that the spikes run along with it (%). Otherwise against it. */
  readonly spikeFollow: number;
  /** How much longer its line is than the way its target is expected to go (px). More spreads the spikes out. */
  readonly spikeExtra: number;
  /** The line is off by up to this much either way (px). */
  readonly spikeError: number;
  /** How far the line strays from straight (px). */
  readonly spikeWobble: number;
  /** Over somebody, it slams about once in this many ticks. */
  readonly slam: number;
}

const SKILLS: Readonly<Record<BotDifficulty, BotSkill>> = {
  easy: { reaction: 20, attack: [90, 90], dash: [240, 360], aimError: 16, spikes: 25, spikeFollow: 0, spikeExtra: 600, spikeError: 260, spikeWobble: 40, slam: 25 },
  medium: { reaction: 8, attack: [55, 75], dash: [100, 260], aimError: 11, spikes: 40, spikeFollow: 35, spikeExtra: 500, spikeError: 90, spikeWobble: 25, slam: 8 },
  hard: { reaction: 0, attack: [40, 60], dash: [60, 200], aimError: 8, spikes: 50, spikeFollow: 100, spikeExtra: 130, spikeError: 60, spikeWobble: 0, slam: 2 },
};

export interface BotOptions {
  readonly difficulty?: BotDifficulty;
  /** Default true. */
  readonly shoot?: boolean;
}

/** Keeps roughly this far from its target (px): close enough to trade shots, far enough to dodge. */
const NEAR = 140, FAR = 380;
/** Doesn't shoot further than this (px). */
const RANGE = 700;
/** Follows its route until it is this close to a target it can see (px). */
const ENGAGE = 600;
/** Gives a route this long (ticks) without getting anywhere. */
const PATIENCE = 100;
/** Icicles are drawn this far above the target (px). */
const SPIKE_HEIGHT = 85;
/** Ticks a spike takes to fall that far. */
const SPIKE_FALL = Math.sqrt((2 * SPIKE_HEIGHT * SUBPX) / ICICLES.gravity);
/** Longest attempt (ticks) at getting over something in the way before trying the other direction. */
const CLIMB = 110;

/**
 * Plays a simple opponent: keeps its distance, hops, dashes, flies up to
 * targets above it, climbs out of pits, leads its shots, and draws icicles
 * along the way it expects its target to go. While its target is out of sight
 * or far off it follows the route it is given; in a fight it only notices
 * walls by not getting anywhere. The same inputs always give the same outputs
 * for a given seed. With a shrine to take or hold it stays in there, whoever
 * is shooting from outside.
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
  private jumpHeld = false;
  /** Doesn't mind walking off an edge in a fight, for now. */
  private dives = false;
  /** Following a route: where it last got somewhere, for how long it hasn't since, and ticks left trying something else. */
  private stuck = { x: 0, y: 0, ticks: 0, wander: 0 };
  private castIn = 60;
  private dashIn = 90;
  /** The line it is drawing: with which button, over how long the spikes then fall, for how long so far and in all (ticks), and how wrong it is about the target. */
  private drawing: { button: number; over: number; age: number; ticks: number; error: number; lead: number; way: number; phase: number } | null = null;
  /** Its target over the last skill.reaction ticks, oldest first. */
  private readonly seen: NonNullable<BotSense['target']>[] = [];
  private readonly skill: BotSkill;
  private readonly shoot: boolean;
  private readonly rand: (n: number) => number;

  constructor(seed: number, { difficulty = DEFAULT_BOT_DIFFICULTY, shoot = true }: BotOptions = {}) {
    this.skill = SKILLS[difficulty];
    this.shoot = shoot;
    this.rand = randomInts(seed);
  }

  decide(sense: BotSense | null): InputFrame {
    if (!sense) {
      this.climb = this.hop = this.blocked = 0;
      this.drawing = null;
      return NEUTRAL_INPUT;
    }
    const { self } = sense, { skill } = this, target = this.notice(sense.target);
    const far = target !== null && Math.hypot(target.x - self.x, target.y - self.y) > ENGAGE;
    let buttons = sense.route && (sense.hidden || sense.must || far) && this.stuck.wander-- <= 0
      ? this.follow(self, sense.route)
      : this.move(self, target) | (this.dir > 0 ? Button.Right : Button.Left);
    this.jumpHeld = (buttons & Button.Jump) !== 0;
    this.lastX = self.x;

    if (!target) this.drawing = null; // lets go of the button
    if (!target) return { ...NEUTRAL_INPUT, buttons, aim: this.dir > 0 ? 0 : AIM_STEPS / 2 };
    let aim = aimAt(target.x - self.x, target.y - self.y, target.vx, target.vy);
    const near = Math.hypot(target.x - self.x, target.y - self.y) < RANGE;
    if (this.drawing) {
      const point = this.draw(this.drawing, target);
      if (point) return { ...NEUTRAL_INPUT, buttons: buttons | this.drawing.button, aim, pointX: Math.round(point.x), pointY: Math.round(point.y) };
      this.drawing = null; // let go: that casts it
      return { ...NEUTRAL_INPUT, buttons, aim };
    }
    if (self.slam && near && !sense.hidden && this.shoot) {
      const under = target.y - self.y, off = target.x + target.vx * (under / SLAM_SPEED) - self.x;
      if (under > SLAM.from && under < SLAM.to && Math.abs(off) < SLAM.reach && this.rand(skill.slam) === 0) return { ...NEUTRAL_INPUT, buttons: buttons | self.slam, aim };
      // Close to being over them: steer there.
      if (under > SLAM.from && Math.abs(off) < SLAM.seek) buttons = (buttons & ~(Button.Left | Button.Right)) | (off > 0 ? Button.Right : Button.Left);
    }
    if (--this.castIn > 0 || !near || sense.hidden || !this.shoot) return { ...NEUTRAL_INPUT, buttons, aim };
    this.castIn = this.wait(skill.attack);
    if (self.icicles && this.rand(100) < skill.spikes) {
      this.drawing = {
        ...self.icicles, age: 0, ticks: 20 + this.rand(15), error: this.either(skill.spikeError), lead: this.rand(101) / 100,
        way: (Math.sign(target.vx) || (this.rand(2) ? 1 : -1)) * (this.rand(100) < skill.spikeFollow ? 1 : -1), phase: this.rand(628) / 100,
      };
      return { ...NEUTRAL_INPUT, buttons, aim }; // starts next tick
    }
    aim = (aim + this.either(Math.round((skill.aimError * AIM_STEPS) / 360)) + AIM_STEPS) % AIM_STEPS;
    return { ...NEUTRAL_INPUT, buttons: buttons | Button.Cast1, aim };
  }

  /** Its target as it was a reaction time ago. */
  private notice(now: BotSense['target']): BotSense['target'] {
    if (!now) {
      this.seen.length = 0;
      return null;
    }
    this.seen.push(now);
    if (this.seen.length > this.skill.reaction + 1) this.seen.shift();
    return this.seen[0]!;
  }

  /**
   * Where to point next, or null when the line is done. It follows the target
   * while drawing, and puts each spike where the target should be when that
   * one comes down: the first soon after letting go, the last much later.
   */
  private draw(d: NonNullable<BotBrain['drawing']>, target: NonNullable<BotSense['target']>): { x: number; y: number } | null {
    if (d.age > d.ticks) return null;
    const along = d.age / d.ticks; // 0: first spike, 1: last
    const until = d.ticks - d.age + ICICLES.castTicks + along * d.over + SPIKE_FALL;
    d.age++;
    const { spikeExtra, spikeWobble } = this.skill;
    return {
      x: target.x + target.vx * d.lead * until + d.way * spikeExtra * (along - 0.5) + d.error + spikeWobble * Math.sin(d.phase * 2 + along * 9),
      y: target.y - SPIKE_HEIGHT + spikeWobble * Math.sin(d.phase + along * 7),
    };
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
      this.dives = this.rand(5) === 0;
      if (Math.abs(dx) > FAR) this.dir = Math.sign(dx);
      else if (target && Math.abs(dx) < NEAR && !above) this.dir = -Math.sign(dx) || 1;
      else if (this.rand(3) === 0) this.dir = -this.dir;
    }
    if (!this.dives && (this.dir > 0 ? self.drop?.right : self.drop?.left)) this.dir = -this.dir;
    if (--this.hop < -10 && this.rand(above ? 12 : 35) === 0) this.hop = above && self.mana > 0.4 ? 50 + this.rand(40) : 4 + this.rand(20);
    let buttons = this.hop > 0 ? Button.Jump : 0;
    if (--this.dashIn <= 0 && self.canDash) {
      this.dashIn = this.wait(this.skill.dash);
      buttons |= Button.Dash | (above || this.rand(3) === 0 ? Button.Up : 0);
    }
    return buttons;
  }

  /** Along a route: walks, jumps and levitates up, drops through ledges, and rests before a climb it hasn't the mana for. */
  private follow(self: BotSense['self'], { dx, dy, climb }: Heading): number {
    const { stuck } = this;
    if (Math.hypot(self.x - stuck.x, self.y - stuck.y) > 40) Object.assign(stuck, { x: self.x, y: self.y, ticks: 0 });
    if (++stuck.ticks > PATIENCE) {
      stuck.ticks = 0;
      stuck.wander = 40 + this.rand(40);
    }
    if (Math.abs(dx) > 12) this.dir = Math.sign(dx);
    let buttons = Math.abs(dx) > 12 ? (dx > 0 ? Button.Right : Button.Left) : 0;
    if (dy < -16) {
      if (self.ground && climb > 90 && self.mana < Math.min(0.95, climb / 600 + 0.1)) return 0;
      if (!self.ground || !this.jumpHeld) buttons |= Button.Jump; // a new jump needs a new press
      if (dy < -120 && self.canDash && !self.ground && this.rand(30) === 0) buttons |= Button.Dash | Button.Up;
    } else if (dy > 20 && self.ground === 'ledge') {
      buttons |= Button.Down | (this.jumpHeld ? 0 : Button.Jump);
    } else if (Math.abs(dx) > 250 && self.canDash && this.rand(60) === 0) {
      buttons |= Button.Dash;
    }
    return buttons;
  }

  private wait([least, extra]: Wait): number {
    return least + this.rand(extra);
  }

  /** Integer from -n to n. */
  private either(n: number): number {
    return this.rand(2 * n + 1) - n;
  }
}

/** Integers in [0, n), always the same ones for a seed. mulberry32. */
function randomInts(seed: number): (n: number) => number {
  return (n) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

/** The angle for a fireball at something (dx, dy) px away moving at (vx, vy), allowing for its flight time and drop. */
function aimAt(dx: number, dy: number, vx: number, vy: number): number {
  const t = (Math.hypot(dx, dy) * SUBPX) / FIREBALL.speed, drop = (FIREBALL.gravity / SUBPX / 2) * t * t;
  const a = Math.atan2(dy + vy * t * 0.5 - drop, dx + vx * t * 0.8); // people change their minds: don't lead fully
  return (Math.round((a / (2 * Math.PI)) * AIM_STEPS) + AIM_STEPS) % AIM_STEPS;
}

/** A server-side opponent. */
export function fighterBot(seed: number, difficulty?: BotDifficulty): Bot {
  const brain = new BotBrain(seed, { ...(difficulty ? { difficulty } : {}) }), finds = pathfinder(seed);
  return (sim, id) => brain.decide(senseFor(sim.state.players, id, sim.config.player, (p, spell) => spellOf(sim.config, p, spell), finds(sim.map, sim.config.player), sim.state.shrine));
}

/** Gives one bot its navigator for the level being played. */
export function pathfinder(seed: number): (map: CompiledMap, cfg: PlayerConfig) => Navigator {
  let nav: Navigator | null = null;
  const random = randomInts(seed ^ 0x5bd1e995);
  return (map, cfg) => (nav?.map === map ? nav : (nav = new Navigator(map, navGrid(map, cfg), random)));
}
