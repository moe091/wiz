import type { RoundRecord, ScoreRow, SideScore } from '@wiz/protocol';

/**
 * The score of a match over its rounds: what each round is worth to the side
 * that wins it, and when nobody can catch up any more. Later rounds count
 * more, so a side that is behind stays in it.
 */
export class MatchScore {
  /** Those finished so far. */
  readonly rounds: RoundRecord[] = [];
  private readonly sides = new Map<number, { points: number; teamPoints: number }>();
  /** What each player has done in all rounds together. */
  private readonly totals = new Map<number, ScoreRow>();

  /** @param roundPoints what each round is worth, one entry per round */
  constructor(readonly roundPoints: readonly number[]) {}

  get played(): number {
    return this.rounds.length;
  }

  /** Takes a side into the match, if it isn't in it yet. */
  enter(side: number): void {
    if (!this.sides.has(side)) this.sides.set(side, { points: 0, teamPoints: 0 });
  }

  /** @param winner the side that won the round, or -1: then nobody gets its points */
  finishRound(winner: number, teamPoints: readonly SideScore[], rows: readonly ScoreRow[] = []): void {
    const worth = this.roundPoints[this.played] ?? 0;
    this.rounds.push({ winner, sides: teamPoints });
    for (const row of rows) this.totals.set(row.playerId, sum(row, this.totals.get(row.playerId)));
    for (const { side, points } of teamPoints) {
      this.enter(side);
      this.sides.get(side)!.teamPoints += points;
    }
    const won = this.sides.get(winner);
    if (won) won.points += worth;
  }

  /** Best first. With equal points, the side with more team points over all rounds. */
  get ranked(): SideScore[] {
    return this.order().map(([side, { points }]) => ({ side, points }));
  }

  /** Totals over all rounds, best first. */
  standings(compare: (a: ScoreRow, b: ScoreRow) => number): ScoreRow[] {
    return [...this.totals.values()].sort((a, b) => compare(a, b) || a.playerId - b.playerId);
  }

  /** Every round has been played, or nobody can catch the leader. */
  get over(): boolean {
    const left = this.roundPoints.slice(this.played).reduce((sum, p) => sum + p, 0);
    const [first, second] = this.order();
    return left === 0 || (first !== undefined && first[1].points > (second?.[1].points ?? 0) + left);
  }

  /** Once it is over: the side that won, or -1 when the top is level in everything. */
  get winner(): number {
    const [first, second] = this.order();
    if (!this.over || !first) return -1;
    return second && first[1].points === second[1].points && first[1].teamPoints === second[1].teamPoints ? -1 : first[0];
  }

  private order(): [number, { points: number; teamPoints: number }][] {
    return [...this.sides].sort(([a, x], [b, y]) => y.points - x.points || y.teamPoints - x.teamPoints || a - b);
  }
}

const sum = (a: ScoreRow, b?: ScoreRow): ScoreRow => (!b ? a : {
  playerId: a.playerId, kills: a.kills + b.kills, deaths: a.deaths + b.deaths, assists: a.assists + b.assists, damage: a.damage + b.damage, shrines: a.shrines + b.shrines,
});
