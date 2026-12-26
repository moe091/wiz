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
  | 'cast' | 'explode' | 'hit' | 'death' | 'respawn';

export interface SimEvent {
  readonly tick: number;
  readonly type: SimEventType;
  /** Subject: the jumper, caster, damaged player, the dead. For 'explode', the caster. */
  readonly player: number;
  /** Counterpart: attacker for 'hit'/'death' (-1 if none), SpellId for 'cast'/'explode', else -1. */
  readonly other: number;
  /** Health removed ('hit'), the projectile's spawnTick ('explode': with the caster, that identifies it), else 0. */
  readonly value: number;
  /** World position for 'explode' and 'hit' (units), else 0. */
  readonly x: number;
  readonly y: number;
}

export function eventKey(e: SimEvent): string {
  return `${e.tick}:${e.type}:${e.player}:${e.other}:${e.value}:${e.x}:${e.y}`;
}
