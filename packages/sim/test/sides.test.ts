import { describe, expect, it } from 'vitest';
import { Simulation, SpellId, px, rect, type ProjectileState } from '../src/index.js';

/** Three players in a row, all within one fireball's splash. The first one's fireball is about to reach the second. */
function row(sides: readonly (number | undefined)[]): Simulation {
  const sim = new Simulation(
    { solids: [rect(0, px(100), px(1000), px(20))], spawns: [100, 200, 240].map((x) => ({ x: px(x), y: px(64) })) },
    { config: { player: { spawnProtectTicks: 0 } } },
  );
  sides.forEach((side, id) => sim.addPlayer(id, side === undefined ? {} : { side }));
  const ball: ProjectileState = { owner: 0, spawnTick: 0, slot: 0, shot: 0, spell: SpellId.Fireball, x: px(170), y: px(80), vx: px(10), vy: 0, age: 0, rewind: 0, charged: 0, hits: [] };
  (sim.state.projectiles as ProjectileState[]).push(ball);
  return sim;
}

describe('sides', () => {
  it('spells fly through allies and leave them alone, but hit the enemy behind', () => {
    const sim = row([1, 1, 0]);
    for (let i = 0; i < 20; i++) sim.step();
    const [, ally, enemy] = sim.state.players;
    expect(ally).toMatchObject({ hp: 100, vx: 0 });
    expect(enemy!.hp).toBeLessThan(100);
  });

  it('without sides, or on different ones, everybody can be hurt', () => {
    for (const sides of [[undefined, undefined, undefined], [0, 1, 2]]) {
      const sim = row(sides);
      for (let i = 0; i < 20; i++) sim.step();
      expect(sim.state.players.map((p) => p.hp < 100)).toEqual([false, true, true]);
    }
  });

  it('survives a snapshot', () => {
    const sim = row([0, 1, 1]), copy = row([]);
    copy.restore(sim.snapshot());
    expect(copy.state.players.map((p) => p.side)).toEqual([0, 1, 1]);
  });
});
