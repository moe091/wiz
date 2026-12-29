import { SUBPX } from '@wiz/sim';
import { either } from '../random.js';
import type { BySkill } from '../skills.js';
import type { Tactic } from './Tactic.js';

interface Drawing {
  readonly worth: number;
  /** How often it draws the way its target is going, so that the spikes run along with it (%). Otherwise against it. */
  readonly follow: number;
  /** How much longer its line is than the way its target is expected to go (px). More spreads the spikes out. */
  readonly extra: number;
  /** The line is off by up to this much either way (px). */
  readonly error: number;
  /** How far the line strays from straight (px). */
  readonly wobble: number;
}

const SKILL: BySkill<Drawing> = {
  easy: { worth: 33, follow: 0, extra: 600, error: 260, wobble: 40 },
  medium: { worth: 67, follow: 35, extra: 500, error: 90, wobble: 25 },
  hard: { worth: 100, follow: 100, extra: 130, error: 60, wobble: 0 },
};

/** Drawn this far above the target (px). */
const HEIGHT = 85;

/**
 * Follows the target while drawing, and puts each spike where the target
 * should be when that one comes down: the first soon after letting go, the
 * last much later.
 */
export const icicles: Tactic = {
  worth: ({ difficulty }) => SKILL[difficulty].worth,
  begin({ target: { vx }, difficulty, rand }, { button, def }) {
    const { follow, extra, error, wobble } = SKILL[difficulty];
    const ticks = 20 + rand(15), off = either(rand, error), lead = rand(101) / 100, phase = rand(628) / 100;
    const way = (Math.sign(vx) || (rand(2) ? 1 : -1)) * (rand(100) < follow ? 1 : -1);
    const fall = Math.sqrt((2 * HEIGHT * SUBPX) / def.gravity);
    let age = 0;
    return ({ target }) => {
      if (age > ticks) return null; // letting go casts it
      const along = age / ticks; // 0: first spike, 1: last
      const until = ticks - age + def.castTicks + along * def.drawSpreadTicks + fall;
      age++;
      return {
        buttons: button,
        point: {
          x: target.x + target.vx * lead * until + way * extra * (along - 0.5) + off + wobble * Math.sin(phase * 2 + along * 9),
          y: target.y - HEIGHT + wobble * Math.sin(phase + along * 7),
        },
      };
    };
  },
};
