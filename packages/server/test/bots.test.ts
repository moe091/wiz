import { describe, expect, it } from 'vitest';
import { AIM_STEPS, Button, SUBPX, Simulation } from '@wiz/sim';
import { level1 } from '@wiz/maps';
import { BotBrain, fighterBot } from '../src/index.js';

/** Bots playing level 1 against each other. */
function match(count: number, seed: number) {
  const sim = new Simulation(level1.def, { seed });
  const bots = Array.from({ length: count }, (_, i) => fighterBot(seed * 100 + i));
  bots.forEach((_, id) => sim.addPlayer(id));
  return {
    sim,
    step(): void {
      const inputs = bots.map((b, id) => b(sim, id));
      inputs.forEach((f, id) => sim.setInput(id, f));
      sim.step();
    },
  };
}

const inPit = (p: { x: number; y: number }): boolean => p.x > 1490 * SUBPX && p.x < 1700 * SUBPX && p.y > 1400 * SUBPX;

describe('bots', () => {
  it('climb out of the pit within a few seconds', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { sim, step } = match(1, seed);
      const p = sim.getPlayer(0)!;
      Object.assign(p, { x: 1590 * SUBPX, y: 1500 * SUBPX });
      let ticks = 0;
      while (ticks < 600 && (ticks === 0 || inPit(p))) {
        step();
        ticks++;
      }
      expect(ticks, `seed ${seed}`).toBeLessThan(360);
    }
  });

  it('fight each other instead of gathering in the pit', () => {
    const { sim, step } = match(4, 1);
    let inside = 0;
    for (let t = 0; t < 60 * 60; t++) {
      step();
      inside += sim.state.players.filter(inPit).length;
    }
    expect(inside / (4 * 60 * 60)).toBeLessThan(0.15);
    expect(sim.state.players.reduce((n, p) => n + p.kills, 0)).toBeGreaterThan(3);
  });

  it('aim near their target, and hold fire when told to or when nobody is close', () => {
    const casts = (shoot: boolean, distance: number): number[] => {
      const brain = new BotBrain(5, shoot), aims: number[] = [];
      for (let i = 0; i < 1800; i++) {
        const f = brain.decide({ self: { x: i % 7, y: 0, mana: 1, canDash: false }, target: { x: distance, y: 0, vx: 0, vy: 0 } });
        if (f.buttons & Button.Cast1) aims.push(f.aim);
      }
      return aims;
    };
    const aims = casts(true, 300);
    expect(aims.length).toBeGreaterThan(15);
    for (const a of aims) expect(Math.min(a, AIM_STEPS - a)).toBeLessThan(AIM_STEPS / 24);
    expect(casts(false, 300)).toHaveLength(0);
    expect(casts(true, 2000)).toHaveLength(0);
  });
});
