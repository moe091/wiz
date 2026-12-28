import { describe, expect, it } from 'vitest';
import { MAX_BUILD, Rarity, UPGRADES, UpgradeId as U, canTake, sameGroup, type UpgradeDef } from '@wiz/sim';
import { Drafts, MATCH_RULES, MatchScore } from '../src/index.js';

describe('MatchScore', () => {
  const play = (rounds: [winner: number, a: number, b: number][]): MatchScore => {
    const m = new MatchScore(MATCH_RULES.roundPoints);
    m.enter(0);
    m.enter(1);
    for (const [winner, a, b] of rounds) m.finishRound(winner, [{ side: 0, points: a }, { side: 1, points: b }]);
    return m;
  };

  it('counts later rounds for more', () => {
    const m = play([[0, 9, 1], [0, 9, 1], [1, 0, 5]]);
    expect(m.ranked).toEqual([{ side: 0, points: 2 }, { side: 1, points: 2 }]); // level: more team points first
    expect(m.over).toBe(false);
  });

  it('is over early once nobody can catch up, not when they could still draw level', () => {
    expect(play([[0, 1, 0], [0, 1, 0], [0, 1, 0]]).over).toBe(false); // 4, and 5 still to win
    const m = play([[0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]]);
    expect([m.over, m.winner]).toEqual([true, 0]);
    expect(play([[1, 0, 1], [0, 1, 0], [0, 1, 0], [-1, 0, 0]]).over).toBe(false); // 3 to 1, with 3 left
  });

  it('decides a tie by team points, and else by nobody', () => {
    const tied: [number, number, number][] = [[-1, 5, 5], [-1, 5, 5], [0, 6, 5], [1, 5, 6], [-1, 5, 5]];
    expect(play(tied)).toMatchObject({ over: true, winner: -1 });
    expect(play([...tied.slice(0, 3), [1, 5, 9], [-1, 5, 5]]).winner).toBe(1);
  });

  it('has no winner before the end', () => {
    expect(play([[0, 9, 0]]).winner).toBe(-1);
  });
});

describe('Drafts', () => {
  const drafts = (catalogue: readonly UpgradeDef[] = UPGRADES): Drafts => new Drafts(MATCH_RULES, catalogue, { rng: 5 });
  const plain = UPGRADES.filter((u) => u.group === null); // seven, equally rare
  const everybody = [0, 1, 2].map((id) => ({ id, extraOptions: id * 3 }));

  it('gives everybody their own options, all different, and more to those who earned them', () => {
    const d = drafts(plain);
    d.begin(everybody);
    const counts = everybody.map(({ id }) => {
      const { options } = d.offerFor(id)!;
      expect(new Set(options).size).toBe(options.length);
      expect(options.every((o) => o >= 0 && o < 7)).toBe(true);
      return options.length;
    });
    expect(counts).toEqual([3, 6, 7]); // no more than there are upgrades
  });

  it('takes a pick only once, and only if it is on offer', () => {
    const d = drafts();
    d.begin(everybody);
    const { number, options } = d.offerFor(0)!;
    expect([d.pick(0, number, 3), d.pick(0, number + 1, 0), d.pick(9, number, 0)]).toEqual([false, false, false]);
    expect([d.pick(0, number, 2), d.pick(0, number, 2)]).toEqual([true, false]);
    expect(d.buildOf(0)).toEqual([options[2]]);
    d.finish(0);
    expect(d.buildOf(0)).toHaveLength(2);
    expect(d.offerFor(0)).toBeNull();
    expect(d.waiting).toEqual([1, 2]);
  });

  it('offers what is equally rare about equally often', () => {
    const d = drafts(plain), seen = new Array<number>(7).fill(0);
    for (let i = 0; i < 2000; i++) {
      d.begin([{ id: 0, extraOptions: 0 }]);
      for (const o of d.offerFor(0)!.options) seen[o]!++;
    }
    for (const n of seen) expect(Math.abs(n - (2000 * 3) / 7)).toBeLessThan(120);
  });

  it('offers rarer upgrades less often', () => {
    const d = drafts(), seen = [0, 0, 0, 0];
    for (let i = 0; i < 3000; i++) {
      d.begin([{ id: 0, extraOptions: 0 }]);
      seen[UPGRADES[d.offerFor(0)!.options[0]!]!.rarity]!++;
    }
    // Nothing is legendary yet, so the others share its part: 60, 25 and 12 out of 97.
    expect(seen.map((n) => Math.round((n / 3000) * 97))).toEqual([expect.closeTo(60, -1), expect.closeTo(25, -0.7), expect.closeTo(12, -0.6), 0]);
    expect([Rarity.Common, Rarity.Legendary]).toEqual([0, 3]);
  });

  it('never offers two of a kind, or what is no use', () => {
    const d = drafts();
    for (let i = 0; i < 300; i++) {
      d.begin([{ id: i, extraOptions: 5 }]);
      for (let offer = d.offerFor(i); offer; offer = d.offerFor(i)) {
        const { options } = offer, build = d.buildOf(i);
        expect(options.every((o) => canTake(build, o))).toBe(true);
        expect(options.some((a, k) => options.some((b, j) => j > k && sameGroup(UPGRADES[a]!, UPGRADES[b]!)))).toBe(false);
        d.pick(i, offer.number, 0);
      }
    }
  });

  it('never counts a click for the next offer, even when the build stays as long as it was', () => {
    const boots = [U.CommonBoots, U.RareBoots, U.EpicBoots].map((id) => UPGRADES[id]!), d = drafts(boots);
    expect(d.take(0, 0)).toBe(true);
    d.begin([{ id: 0, extraOptions: 0 }]);
    const first = d.offerFor(0)!;
    expect(d.pick(0, first.number, 0)).toBe(true);
    expect(d.buildOf(0)).toHaveLength(1);
    expect(d.pick(0, first.number, 0)).toBe(false);
  });

  it('ends a turn when there is nothing left to pick', () => {
    const d = drafts([UPGRADES[U.VampiricCloak]!]);
    d.begin([{ id: 0, extraOptions: 0 }]);
    d.pick(0, d.offerFor(0)!.number, 0);
    expect([d.offerFor(0), d.waiting, d.buildOf(0)]).toEqual([null, [], [0]]);
    d.begin([{ id: 0, extraOptions: 0 }]);
    d.finish(0);
    d.enter(1, true);
    expect([d.waiting, d.buildOf(1)]).toEqual([[], [0]]); // caught up, and has nothing to pick either
  });

  it('gives any upgrade for free to those who may, and offers nothing that makes useless', () => {
    const d = drafts();
    d.begin([{ id: 0, extraOptions: 5 }]);
    expect([d.take(0, U.EpicBoots), d.take(0, U.CommonBoots), d.take(0, 200)]).toEqual([true, false, false]);
    expect(d.offerFor(0)).toMatchObject({ picksLeft: 2 });
    expect(d.offerFor(0)!.options.every((o) => canTake(d.buildOf(0), o))).toBe(true);
    for (let i = 0; i < 100; i++) d.take(0, U.Vitality);
    expect(d.buildOf(0)).toHaveLength(MAX_BUILD);
    d.finish(0);
    expect(d.buildOf(0)).toHaveLength(MAX_BUILD);
  });

  it('lets newcomers catch up', () => {
    const d = drafts(plain);
    d.begin(everybody);
    d.begin(everybody);
    d.enter(7, false);
    expect(d.buildOf(7)).toHaveLength(4);
    d.enter(8, true);
    expect([d.buildOf(8).length, d.offerFor(8)!.picksLeft]).toEqual([2, 2]);
  });
});
