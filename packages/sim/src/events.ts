/**
 * Things that happened during a step, for effects and sounds. Events are
 * derived output, not state: they are never serialized or hashed.
 *
 * `tick` is the sim tick the step produced (sim.tick after the step). When the
 * netcode layer rolls back and re-steps, the same events come out again with
 * identical fields, so presentation can de-duplicate by eventKey().
 */
export type SimEventType =
  | 'jump' | 'land' | 'dash' | 'dropThrough' | 'crushed'
  /** 'blocked': a hit that did nothing, as its target is immune. */
  /** 'parry': destroyed an opponent's projectile, which didn't explode. */
  | 'cast' | 'explode' | 'parry' | 'hit' | 'blocked' | 'death' | 'respawn'
  /** A shrine opened, a side claimed one, and one for each of its players who were there. */
  | 'shrineOpen' | 'shrineClaim' | 'shrineHelp';

export interface SimEvent {
  readonly tick: number;
  readonly type: SimEventType;
  /** Subject: the jumper, caster, damaged player, whoever blocked, the dead. For 'explode', the caster. -1 when it is about nobody in particular. */
  readonly player: number;
  /** Counterpart: attacker for 'hit'/'blocked'/'death' (-1 if none), whose projectile it was for 'parry', SpellId for 'cast'/'explode', the side for 'shrineClaim'/'shrineHelp', else -1. */
  readonly other: number;
  /** Health removed ('hit'), the projectile's shotId ('explode', 'parry': with its caster, that identifies it), the area (all about shrines), else 0. */
  readonly value: number;
  /** World position for 'explode', 'parry', 'hit' and 'blocked' (units), else 0. */
  readonly x: number;
  readonly y: number;
  /** 'explode': the projectile was charged. Left out otherwise. */
  readonly charged?: true;
}

export function eventKey(e: SimEvent): string {
  return `${e.tick}:${e.type}:${e.player}:${e.other}:${e.value}:${e.x}:${e.y}`;
}
