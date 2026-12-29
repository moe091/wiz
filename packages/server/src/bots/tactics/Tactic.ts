import type { RandomInts } from '../random.js';
import type { BotSense, ReadySpell, Seen } from '../sense.js';
import type { BotDifficulty } from '../skills.js';

/** What a tactic goes by, on one tick. */
export interface Situation {
  readonly self: BotSense['self'];
  /** As the bot has noticed it: its reaction time ago. */
  readonly target: Seen;
  /** Something solid is in between. */
  readonly hidden: boolean;
  readonly difficulty: BotDifficulty;
  readonly rand: RandomInts;
}

/** What to do on one tick of a cast, on top of moving around. */
export interface Act {
  /** Held this tick. */
  readonly buttons: number;
  /** Default: at the target. */
  readonly aim?: number;
  /** Where to point (px). */
  readonly point?: { readonly x: number; readonly y: number };
  /** Without touching any movement keys. */
  readonly still?: boolean;
}

/** A cast in progress, asked once a tick, starting right away. Null: done, and the button is let go. */
export type Cast = (s: Situation) => Act | null;

/** Something to be had right now, or nearly. */
export interface Chance {
  /** Cast it this tick. */
  readonly now: boolean;
  /** Which way to go to get there. 0: stay on course. */
  readonly steer: -1 | 0 | 1;
}

/**
 * How bots use one spell. A bot knows nothing about particular spells: it
 * asks the tactics of those it has ready. Tactics keep nothing between
 * casts, so all bots share them; what a cast has to remember is in its Cast.
 */
export interface Tactic {
  /**
   * When it is time to attack somebody in sight: how likely it picks this,
   * compared to a fireball's 100. 0: no use at the moment.
   */
  worth(s: Situation, spell: ReadySpell): number;
  begin(s: Situation, spell: ReadySpell): Cast;
  /** For a spell that has to wait for its moment, asked every tick. */
  watch?(s: Situation, spell: ReadySpell): Chance | null;
}

/** Presses the button for one tick. */
export const press = (act: Act): Cast => {
  let done = false;
  return () => (done ? null : ((done = true), act));
};
