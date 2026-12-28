import { assertInt, seconds } from './fixed.js';

/**
 * Rules of a mode that the simulation has to know, because they decide where
 * players are or who counts where. Everything else about winning is up to the
 * server's GameMode. Integers, part of SimConfig. Times in ticks.
 */
export interface RulesConfig {
  /** 1: sides fight over the level's shrine areas (shrines.ts). */
  readonly shrines: number;
  /** From the start of the round until the first shrine opens, and from each claim until the next one does. */
  readonly shrineFirstTicks: number;
  readonly shrineNextTicks: number;
  /** Progress moves once every this long, by how many there were in between. */
  readonly shrinePulseTicks: number;
  /** Progress that claims a shrine; what each player more than the next largest side adds per pulse; what an empty one loses. */
  readonly shrineFull: number;
  readonly shrineGain: number;
  readonly shrineDecay: number;
  /** Deaths cost up to this much more time, growing evenly from nothing at the start of the round until lateAfterTicks. */
  readonly lateRespawnTicks: number;
  readonly lateAfterTicks: number;
}

export const DEFAULT_RULES: RulesConfig = {
  shrines: 0,
  shrineFirstTicks: seconds(25),
  shrineNextTicks: seconds(25),
  shrinePulseTicks: seconds(3),
  shrineFull: 100,
  shrineGain: 10,
  shrineDecay: 3,
  lateRespawnTicks: 0,
  lateAfterTicks: seconds(180),
};

/** Wire order. Append only; bump CONFIG_VERSION on any change. */
export const RULES_KEYS = [
  'shrines', 'shrineFirstTicks', 'shrineNextTicks', 'shrinePulseTicks', 'shrineFull', 'shrineGain', 'shrineDecay', 'lateRespawnTicks', 'lateAfterTicks',
] as const satisfies readonly (keyof RulesConfig)[];

type MissingRule = Exclude<keyof RulesConfig, (typeof RULES_KEYS)[number]>;
// Compile error if a RulesConfig field is missing from RULES_KEYS.
const _allRules: MissingRule extends never ? true : MissingRule = true;
void _allRules;

export function checkRules(r: RulesConfig): void {
  for (const k of RULES_KEYS) {
    assertInt(`rules.${k}`, r[k]);
    if (r[k] < 0) throw new RangeError(`rules.${k} can't be negative`);
  }
  for (const k of ['shrineFirstTicks', 'shrineNextTicks', 'shrinePulseTicks', 'shrineFull', 'lateAfterTicks'] as const) {
    if (r[k] === 0) throw new RangeError(`rules.${k} must be positive`);
  }
}
