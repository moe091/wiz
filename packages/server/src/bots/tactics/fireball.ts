import { AIM_STEPS, FIREBALL, SUBPX } from '@wiz/sim';
import { either } from '../random.js';
import type { BySkill } from '../skills.js';
import { press, type Tactic } from './Tactic.js';

/** Aim error, up to this many degrees either way. */
const ERROR: BySkill<number> = { easy: 16, medium: 11, hard: 8 };

export const fireball: Tactic = {
  worth: () => 100,
  begin({ self, target, difficulty, rand }, { button }) {
    const aim = aimAt(target.x - self.x, target.y - self.y, target.vx, target.vy);
    return press({ buttons: button, aim: (aim + either(rand, Math.round((ERROR[difficulty] * AIM_STEPS) / 360)) + AIM_STEPS) % AIM_STEPS });
  },
};

/** The angle for a fireball at something (dx, dy) px away moving at (vx, vy), allowing for its flight time and drop. */
export function aimAt(dx: number, dy: number, vx: number, vy: number): number {
  const t = (Math.hypot(dx, dy) * SUBPX) / FIREBALL.speed, drop = (FIREBALL.gravity / SUBPX / 2) * t * t;
  const a = Math.atan2(dy + vy * t * 0.5 - drop, dx + vx * t * 0.8); // people change their minds: don't lead fully
  return (Math.round((a / (2 * Math.PI)) * AIM_STEPS) + AIM_STEPS) % AIM_STEPS;
}
