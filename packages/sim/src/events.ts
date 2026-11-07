/**
 * Things that happened during a step, for effects and sounds. Events are
 * derived output, not state: they are never serialized or hashed.
 *
 * `tick` is the sim tick the step produced (sim.tick after the step). When the
 * netcode layer rolls back and re-steps, the same events come out again with
 * the same tick, so presentation can de-duplicate by (tick, type, player).
 */
export type SimEventType = 'jump' | 'land' | 'dash' | 'dropThrough' | 'crushed';

export interface SimEvent {
  readonly tick: number;
  readonly type: SimEventType;
  readonly player: number;
}
