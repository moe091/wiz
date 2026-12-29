import { AIM_STEPS, SUBPX } from '@wiz/sim';
import { either } from '../random.js';
import type { BySkill } from '../skills.js';
import { press, type Tactic } from './Tactic.js';

/** Nobody but those who are really close, when it is time to attack: then rather than a fireball. */
const WORTH: BySkill<number> = { easy: 60, medium: 150, hard: 300 };
/** Aim error, up to this many degrees either way. */
const ERROR: BySkill<number> = { easy: 35, medium: 20, hard: 10 };

export const slash: Tactic = {
  worth({ self, target, difficulty }, { def }) {
    const wait = def.castTicks, d = Math.hypot(target.x + target.vx * wait - self.x, target.y + target.vy * wait - self.y);
    return d < (def.speed * def.lifetimeTicks + def.size / 2) / SUBPX ? WORTH[difficulty] : 0;
  },
  begin({ self, target, difficulty, rand }, { button, def }) {
    const at = def.castTicks, angle = Math.atan2(target.y + target.vy * at - self.y, target.x + target.vx * at - self.x);
    const off = either(rand, Math.round((ERROR[difficulty] * AIM_STEPS) / 360));
    return press({ buttons: button, aim: (Math.round((angle / (2 * Math.PI)) * AIM_STEPS) + off + 2 * AIM_STEPS) % AIM_STEPS });
  },
};
