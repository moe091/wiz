import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAYER_CONFIG as C, NO_ONE_WAY, Simulation, type InputFrame } from '../src/index.js';
import { arenaMap, randomInputs } from './fixtures.js';

const PLAYERS = 8;
const TICKS = 3600; // one minute of play

function newSim(): Simulation {
  const sim = new Simulation(arenaMap(), { seed: 1234 });
  for (let id = 0; id < PLAYERS; id++) sim.addPlayer(id);
  return sim;
}

function run(sim: Simulation, inputs: InputFrame[][], from: number, to: number, onTick?: (t: number) => void): number[] {
  const hashes: number[] = [];
  for (let t = from; t < to; t++) {
    const frame = inputs[t]!;
    for (let id = 0; id < PLAYERS; id++) sim.setInput(id, frame[id]!);
    sim.step();
    onTick?.(t);
    hashes.push(sim.hash());
  }
  return hashes;
}

describe('determinism', () => {
  const inputs = randomInputs(99, PLAYERS, TICKS);

  it('produces identical hashes for identical inputs', () => {
    expect(run(newSim(), inputs, 0, TICKS)).toEqual(run(newSim(), inputs, 0, TICKS));
  });

  it('continues identically after snapshot and restore', () => {
    const a = newSim();
    const full = run(a, inputs, 0, TICKS);

    const b = newSim();
    run(b, inputs, 0, 1000);
    const snap = b.snapshot();
    const c = new Simulation(arenaMap(), { seed: 999 }); // different seed: restore must overwrite everything
    c.restore(snap);
    expect(run(c, inputs, 1000, TICKS)).toEqual(full.slice(1000));
  });

  it('rolls back and resimulates to the same result', () => {
    const sim = newSim();
    const reference = run(newSim(), inputs, 0, 2000);
    run(sim, inputs, 0, 1500);
    const snap = sim.snapshot();
    // Diverge with garbage inputs, then roll back.
    run(sim, randomInputs(5, PLAYERS, 2000), 1500, 1600);
    sim.restore(snap);
    expect(run(sim, inputs, 1500, 2000)).toEqual(reference.slice(1500));
  });

  it('matches the golden replay (fails when sim behaviour changes)', () => {
    const hashes = run(newSim(), inputs, 0, TICKS);
    const sampled = hashes.filter((_, t) => t % 300 === 299).map((h) => h.toString(16));
    expect(sampled).toMatchSnapshot();
  });

  it('never leaves a living player inside solid geometry; keeps mana and hp in range', () => {
    const sim = newSim();
    run(sim, inputs, 0, TICKS, () => {
      for (const p of sim.state.players) {
        expect(p.hp).toBeGreaterThanOrEqual(p.respawnTicks > 0 ? -1000 : 1);
        expect(p.hp).toBeLessThanOrEqual(C.maxHp);
        if (p.respawnTicks > 0) continue; // the dead don't collide: platforms pass through them
        const inside = sim.collider.firstOverlap(p.x, p.y, p.x + C.width, p.y + C.height, NO_ONE_WAY, -1);
        if (inside >= 0) throw new Error(`tick ${sim.tick}: player ${p.id} inside solid ${inside}`);
        expect(p.mana).toBeGreaterThanOrEqual(0);
        expect(p.mana).toBeLessThanOrEqual(C.maxMana);
      }
    });
  });
});
