import type { CompiledMap } from './map.js';
import type { PlayerConfig } from './config.js';
import type { SimEvent } from './events.js';
import type { RulesConfig } from './rules.js';
import type { SpellDef } from './spells.js';
import type { PlayerState, SimState } from './state.js';
import type { StatusGrant } from './statuses.js';
import type { Collider } from './world.js';

export interface StepContext {
  readonly map: CompiledMap;
  readonly collider: Collider;
  /** What all players share: body size and the like. For one player's own stats, use statsOf. */
  readonly cfg: PlayerConfig;
  readonly statsOf: (p: Readonly<PlayerState>) => PlayerConfig;
  /** The statuses a player's upgrades put them under when somebody hurts them. */
  readonly whenHurt: (p: Readonly<PlayerState>) => readonly StatusGrant[];
  /** A spell as this player casts it, or as it is without upgrades if they are gone. Undefined if there is no such spell. */
  readonly spellOf: (p: Readonly<PlayerState> | undefined, spell: number) => SpellDef | undefined;
  readonly rules: RulesConfig;
  readonly events: SimEvent[];
  /** Tick being produced by the current step. */
  tick: number;
  /** The state being stepped (replaced on restore). */
  state: SimState;
}

export function emit(
  ctx: StepContext, type: SimEvent['type'], player: number, other = -1, value = 0, x = 0, y = 0,
): void {
  ctx.events.push({ tick: ctx.tick, type, player, other, value, x, y });
}

export function spendMana(cfg: PlayerConfig, p: PlayerState, amount: number): void {
  if (amount <= 0) return; // free: doesn't hold up regeneration either
  p.mana -= amount;
  p.manaDelay = cfg.manaRegenDelayTicks;
}
