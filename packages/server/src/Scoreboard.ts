import { TICK_RATE, type SimEvent } from '@wiz/sim';
import type { ScoreRow } from '@wiz/protocol';

/** Damage this recent earns an assist when someone else gets the kill. */
export const ASSIST_TICKS = 10 * TICK_RATE;

type Score = { -readonly [K in keyof ScoreRow]: ScoreRow[K] };

/** Keeps score for one round, from the authoritative sim's events. */
export class Scoreboard {
  /** Set on every change; the lobby clears it once the scores are sent. */
  changed = true;
  private readonly scores = new Map<number, Score>();
  /** victim -> attacker -> tick of their last hit, since the victim last died. */
  private readonly recentHits = new Map<number, Map<number, number>>();

  add(playerId: number): void {
    this.scores.set(playerId, { playerId, kills: 0, deaths: 0, assists: 0, damage: 0 });
    this.changed = true;
  }

  remove(playerId: number): void {
    this.scores.delete(playerId);
    this.recentHits.delete(playerId);
    for (const hits of this.recentHits.values()) hits.delete(playerId);
    this.changed = true;
  }

  apply(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'hit') this.hit(e);
      else if (e.type === 'death') this.death(e);
    }
  }

  ranked(compare: (a: ScoreRow, b: ScoreRow) => number): ScoreRow[] {
    return [...this.scores.values()].map((s) => ({ ...s })).sort((a, b) => compare(a, b) || a.playerId - b.playerId);
  }

  private hit({ player: victim, other: attacker, value, tick }: SimEvent): void {
    if (attacker === victim) return;
    const score = this.scores.get(attacker);
    if (!score) return; // no attacker, or they have left
    score.damage += value;
    this.changed = true;
    let hits = this.recentHits.get(victim);
    if (!hits) this.recentHits.set(victim, (hits = new Map()));
    hits.set(attacker, tick);
  }

  private death({ player: victim, other: killerId, tick }: SimEvent): void {
    this.changed = true;
    const dead = this.scores.get(victim);
    if (dead) dead.deaths++;
    const killer = killerId === victim ? undefined : this.scores.get(killerId);
    if (killer) {
      killer.kills++;
      for (const [id, at] of this.recentHits.get(victim) ?? []) {
        const helper = this.scores.get(id);
        if (helper && id !== killerId && tick - at <= ASSIST_TICKS) helper.assists++;
      }
    }
    this.recentHits.delete(victim);
  }
}
