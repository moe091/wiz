import { AIM_STEPS, SUBPX, TURN_STEPS } from '@wiz/sim';
import { either } from '../random.js';
import type { BySkill } from '../skills.js';
import type { Tactic } from './Tactic.js';

interface Aiming {
  readonly worth: number;
  /** Off by up to this many degrees either way, somewhere else every ERROR_TICKS. */
  readonly error: number;
  /** Gives up after this long (ticks) of its target being behind something, or too fast for it. */
  readonly patience: number;
}

const SKILL: BySkill<Aiming> = {
  easy: { worth: 30, error: 9, patience: 30 },
  medium: { worth: 45, error: 5, patience: 22 },
  hard: { worth: 60, error: 2.5, patience: 15 },
};
const ERROR_TICKS = 25;
/** With less mana than this (0..1) it isn't worth standing still for. */
const MANA = 0.3;
/** Closer than this (px), people run around it. */
const CLOSE = 120;

/** Keeps it on somebody for as long as that works out. */
export const arcaneLaser: Tactic = {
  worth({ self, target, difficulty }, { def }) {
    const d = Math.hypot(target.x - self.x, target.y - self.y);
    return self.mana <= MANA || d < CLOSE || d > (def.fieldLength / SUBPX) * 0.8 ? 0 : SKILL[difficulty].worth;
  },
  begin({ difficulty, rand }, { button, def }) {
    const { error, patience } = SKILL[difficulty], most = Math.round((error * AIM_STEPS) / 360);
    let age = 0, off = either(rand, most), last: number | null = null, missing = 0;
    return ({ self, target, hidden }) => {
      if (age++ >= def.channelTicks) return null;
      if (age % ERROR_TICKS === 0) off = either(rand, most);
      const to = Math.round((Math.atan2(target.y - self.y, target.x - self.x) / (2 * Math.PI)) * AIM_STEPS);
      // It can't see how far the beam has turned, but knows how fast that goes.
      const moved = last === null ? 0 : Math.abs(((to - last + AIM_STEPS * 1.5) % AIM_STEPS) - AIM_STEPS / 2);
      last = to;
      missing = hidden || moved * TURN_STEPS > def.turnSpeed ? missing + 1 : Math.max(0, missing - 1);
      if (missing > patience) return null;
      return { buttons: button, aim: (to + off + AIM_STEPS) % AIM_STEPS, still: true };
    };
  },
};
