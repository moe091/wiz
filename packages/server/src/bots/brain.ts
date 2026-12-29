import { AIM_STEPS, Button, NEUTRAL_INPUT, spellOf, type CompiledMap, type InputFrame, type PlayerConfig } from '@wiz/sim';
import type { Bot } from '../Lobby.js';
import { Navigator, navGrid, type Heading } from '../navigation.js';
import { randomInts, type RandomInts } from './random.js';
import { senseFor, type BotSense, type Seen } from './sense.js';
import { DEFAULT_BOT_DIFFICULTY, SKILLS, type BotDifficulty, type BotSkill, type Wait } from './skills.js';
import { aimAt, tacticFor, type Cast, type Situation } from './tactics/index.js';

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
/** Longest attempt (ticks) at getting over something in the way before trying the other direction. */
const CLIMB = 110;

/**
 * Plays a simple opponent: keeps its distance, hops, dashes, flies up to
 * targets above it and climbs out of pits. Which spell it uses and how is up
 * to the tactics of those it has (tactics/). While its target is out of sight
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
  /** The spell it is in the middle of. */
  private casting: Cast | null = null;
  /** Its target over the last skill.reaction ticks, oldest first. */
  private readonly seen: Seen[] = [];
  private readonly difficulty: BotDifficulty;
  private readonly skill: BotSkill;
  private readonly shoot: boolean;
  private readonly rand: RandomInts;

  constructor(seed: number, { difficulty = DEFAULT_BOT_DIFFICULTY, shoot = true }: BotOptions = {}) {
    this.difficulty = difficulty;
    this.skill = SKILLS[difficulty];
    this.shoot = shoot;
    this.rand = randomInts(seed);
  }

  decide(sense: BotSense | null): InputFrame {
    if (!sense) {
      this.climb = this.hop = this.blocked = 0;
      this.casting = null;
      return NEUTRAL_INPUT;
    }
    const { self } = sense, target = this.notice(sense.target);
    if (!target) {
      this.casting = null; // lets go of the button
      return { ...NEUTRAL_INPUT, buttons: this.go(sense, null), aim: this.dir > 0 ? 0 : AIM_STEPS / 2 };
    }
    const s: Situation = { self, target, hidden: sense.hidden ?? false, difficulty: this.difficulty, rand: this.rand };
    const steer = this.casting ? 0 : this.attack(s);
    const act = this.casting?.(s) ?? null;
    if (!act) this.casting = null;
    let buttons = 0;
    if (act?.still) this.jumpHeld = false;
    else buttons = this.go(sense, target);
    if (steer !== 0) buttons = (buttons & ~(Button.Left | Button.Right)) | (steer > 0 ? Button.Right : Button.Left);
    return {
      ...NEUTRAL_INPUT, buttons: buttons | (act?.buttons ?? 0), aim: act?.aim ?? aimAt(target.x - self.x, target.y - self.y, target.vx, target.vy),
      ...(act?.point ? { pointX: Math.round(act.point.x), pointY: Math.round(act.point.y) } : {}),
    };
  }

  /** Begins a cast if there is reason to. Returns which way to go for a chance at one, or 0. */
  private attack(s: Situation): number {
    const { self, target, hidden } = s;
    const may = this.shoot && !hidden && Math.hypot(target.x - self.x, target.y - self.y) < RANGE;
    const due = --this.castIn <= 0 && may;
    if (!may) return 0;
    let steer = 0;
    for (const spell of self.spells) {
      const tactic = tacticFor(spell.id), chance = tactic?.watch?.(s, spell);
      if (chance?.now) {
        this.casting = tactic!.begin(s, spell);
        return 0;
      }
      steer ||= chance?.steer ?? 0;
    }
    if (!due) return steer;
    this.castIn = this.wait(this.skill.attack);
    // One of those that are any use, some more likely than others.
    const options = self.spells.map((spell) => ({ spell, worth: tacticFor(spell.id)?.worth(s, spell) ?? 0 })).filter((o) => o.worth > 0);
    let pick = this.rand(Math.max(1, options.reduce((sum, o) => sum + o.worth, 0)));
    const chosen = options.find((o) => (pick -= o.worth) < 0);
    if (chosen) this.casting = tacticFor(chosen.spell.id)!.begin(s, chosen.spell);
    return steer;
  }

  /** Movement keys for this tick. */
  private go(sense: BotSense, target: Seen | null): number {
    const { self } = sense, far = target !== null && Math.hypot(target.x - self.x, target.y - self.y) > ENGAGE;
    const buttons = sense.route && (sense.hidden || sense.must || far) && this.stuck.wander-- <= 0
      ? this.follow(self, sense.route)
      : this.move(self, target) | (this.dir > 0 ? Button.Right : Button.Left);
    this.jumpHeld = (buttons & Button.Jump) !== 0;
    this.lastX = self.x;
    return buttons;
  }

  /** Its target as it was a reaction time ago. */
  private notice(now: Seen | null): Seen | null {
    if (!now) {
      this.seen.length = 0;
      return null;
    }
    this.seen.push(now);
    if (this.seen.length > this.skill.reaction + 1) this.seen.shift();
    return this.seen[0]!;
  }

  private move(self: BotSense['self'], target: Seen | null): number {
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
