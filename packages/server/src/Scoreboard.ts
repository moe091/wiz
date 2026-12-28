import { TICK_RATE, type SimEvent } from '@wiz/sim';
import type { ScoreRow } from '@wiz/protocol';
import type { SideTotals } from './GameMode.js';

/** Damage this recent earns an assist when someone else gets the kill. */
export const ASSIST_TICKS = 10 * TICK_RATE;

type Score = { -readonly [K in keyof ScoreRow]: ScoreRow[K] };

/** Keeps score for one round, from the authoritative sim's events. */
export class Scoreboard {
  /** Set on every change; the lobby clears it once the scores are sent. */
  changed = true;
  private readonly scores = new Map<number, Score>();
  /** By player; those without a side aren't in it. */
  private readonly sideOf = new Map<number, number>();
  /** Stays when players leave. */
  private readonly totals = new Map<number, { -readonly [K in keyof SideTotals]: number }>();
  /** victim -> attacker -> tick of their last hit, since the victim last died. */
  private readonly recentHits = new Map<number, Map<number, number>>();

  /** @param side -1 when there are none */
  add(playerId: number, side = -1): void {
    if (side >= 0) {
      this.sideOf.set(playerId, side);
      if (!this.totals.has(side)) this.totals.set(side, { kills: 0, damage: 0, shrines: 0 });
    }
    this.scores.set(playerId, { playerId, kills: 0, deaths: 0, assists: 0, damage: 0, shrines: 0 });
    this.changed = true;
  }

  remove(playerId: number): void {
    this.scores.delete(playerId);
    this.sideOf.delete(playerId);
    this.recentHits.delete(playerId);
    for (const hits of this.recentHits.values()) hits.delete(playerId);
    this.changed = true;
  }

  apply(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'hit') this.hit(e);
      else if (e.type === 'death') this.death(e);
      else if (e.type === 'shrineClaim') this.count(this.totals.get(e.other));
      else if (e.type === 'shrineHelp') this.count(this.scores.get(e.player));
    }
  }

  ranked(compare: (a: ScoreRow, b: ScoreRow) => number): ScoreRow[] {
    return [...this.scores.values()].map((s) => ({ ...s })).sort((a, b) => compare(a, b) || a.playerId - b.playerId);
  }

  /** What each side has done so far. */
  sides(): ReadonlyMap<number, SideTotals> {
    return this.totals;
  }

  private count(who: { shrines: number } | undefined): void {
    if (who) who.shrines++;
    this.changed = true;
  }

  private sideTotals(playerId: number): { kills: number; damage: number } | undefined {
    return this.totals.get(this.sideOf.get(playerId) ?? -1);
  }

  private hit({ player: victim, other: attacker, value, tick }: SimEvent): void {
    if (attacker === victim) return;
    const score = this.scores.get(attacker);
    if (!score) return; // no attacker, or they have left
    score.damage += value;
    const side = this.sideTotals(attacker);
    if (side) side.damage += value;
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
      const side = this.sideTotals(killerId);
      if (side) side.kills++;
      for (const [id, at] of this.recentHits.get(victim) ?? []) {
        const helper = this.scores.get(id);
        if (helper && id !== killerId && tick - at <= ASSIST_TICKS) helper.assists++;
      }
    }
    this.recentHits.delete(victim);
  }
}
