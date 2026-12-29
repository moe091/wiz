import { SpellId } from '@wiz/sim';
import { arcaneLaser } from './arcaneLaser.js';
import { arcaneTorrent } from './arcaneTorrent.js';
import { fireball } from './fireball.js';
import { icicles } from './icicles.js';
import { slam } from './slam.js';
import { slash } from './slash.js';
import type { Tactic } from './Tactic.js';

/** How bots use each spell: a file each. A new spell without one is a compile error. */
const TACTICS: Readonly<Record<SpellId, Tactic>> = {
  [SpellId.Fireball]: fireball,
  [SpellId.Icicles]: icicles,
  [SpellId.Slam]: slam,
  [SpellId.ArcaneTorrent]: arcaneTorrent,
  [SpellId.ArcaneLaser]: arcaneLaser,
  [SpellId.Slash]: slash,
};

export const tacticFor = (spell: number): Tactic | undefined => (TACTICS as Readonly<Record<number, Tactic>>)[spell];
export { aimAt } from './fireball.js';
export type * from './Tactic.js';
