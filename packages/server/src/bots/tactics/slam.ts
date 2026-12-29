import { SUBPX } from '@wiz/sim';
import type { BySkill } from '../skills.js';
import { press, type Tactic } from './Tactic.js';

/** Over somebody, it slams about once in this many ticks. */
const HESITATES: BySkill<number> = { easy: 25, medium: 8, hard: 2 };
/** Where somebody has to be: this far below, and this far to the side at most; from how far it steers over them (px). */
const BELOW = { from: 50, to: 380 }, REACH = 45, SEEK = 110;

/** Whenever it is over somebody, whatever else it is up to. */
export const slam: Tactic = {
  worth: () => 0,
  begin: (_, { button }) => press({ buttons: button }),
  watch({ self, target, difficulty, rand }, { def }) {
    const under = target.y - self.y, off = target.x + target.vx * ((under * SUBPX) / def.speed) - self.x;
    if (self.ground || under <= BELOW.from || Math.abs(off) >= SEEK) return null;
    return { now: under < BELOW.to && Math.abs(off) < REACH && rand(HESITATES[difficulty]) === 0, steer: off > 0 ? 1 : -1 };
  },
};
