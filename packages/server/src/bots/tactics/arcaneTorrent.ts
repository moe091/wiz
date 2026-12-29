import { SUBPX } from '@wiz/sim';
import { either } from '../random.js';
import type { BySkill } from '../skills.js';
import type { Tactic } from './Tactic.js';

interface Placing {
  readonly worth: number;
  /** Off by up to this much either way (px). */
  readonly error: number;
  /** How much of the way its target is going it allows for (%). */
  readonly lead: number;
  /** Notices only after this long (ticks) that nobody is in it anymore. */
  readonly lingers: number;
}

const SKILL: BySkill<Placing> = {
  easy: { worth: 40, error: 90, lead: 0, lingers: 25 },
  medium: { worth: 90, error: 45, lead: 60, lingers: 12 },
  hard: { worth: 160, error: 18, lead: 100, lingers: 4 },
};

/** The tip goes this far in front of the target (part of the cone's length), which is then in the middle of it. */
const BEFORE = 0.45;
/** With less mana than this (0..1) it isn't worth standing still for. */
const MANA = 0.25;
/** Whoever moves faster than this (px/tick) is out of it before it hurts: then it is worth only so much of the usual. */
const FAST = 1.5, SELDOM = 0.12;

/** Puts it on somebody within reach, and keeps it up for as long as they stay in there. */
export const arcaneTorrent: Tactic = {
  worth({ self, target, difficulty }, { def }) {
    const reachable = Math.hypot(target.x - self.x, target.y - self.y) < def.range / SUBPX;
    if (!reachable || self.mana <= MANA) return 0;
    return Math.round(SKILL[difficulty].worth * (Math.hypot(target.vx, target.vy) > FAST ? SELDOM : 1));
  },
  begin({ self, target, difficulty, rand }, { button, def }) {
    const { error, lead, lingers } = SKILL[difficulty];
    const at = (def.pulseTicks * lead) / 100; // where they are at the first pulse
    const x = target.x + target.vx * at + either(rand, error), y = target.y + target.vy * at + either(rand, error);
    const dx = x - self.x, dy = y - self.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    const length = def.fieldLength / SUBPX, before = Math.min(BEFORE * length, d), tip = { x: x - ux * before, y: y - uy * before }, half = def.fieldWidth / SUBPX / 2;
    let age = 0, missing = 0;
    return ({ target }) => {
      const tx = target.x - tip.x, ty = target.y - tip.y, along = tx * ux + ty * uy, across = Math.abs(ty * ux - tx * uy);
      const inside = along > -10 && along < length + 10 && across < half;
      missing = inside ? 0 : missing + 1;
      const leaving = inside && age >= def.burstAfterTicks && Math.hypot(target.vx, target.vy) > FAST; // the blast gets them on their way out
      if (age++ >= def.channelTicks || leaving || (age > def.pulseTicks && missing > lingers)) return null;
      return { buttons: button, point: tip, still: true };
    };
  },
};
