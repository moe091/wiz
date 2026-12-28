import { describe, expect, it } from 'vitest';
import { AIM_STEPS, Button, SUBPX, Simulation, SpellId, UpgradeId, type Build } from '@wiz/sim';
import { level1 } from '@wiz/maps';
import { BOT_DIFFICULTIES, BotBrain, fighterBot, type BotDifficulty } from '../src/index.js';

/** Bots playing level 1 against each other. */
function match(count: number, seed: number, difficulty: BotDifficulty = 'hard', upgrades: Build = []) {
  const sim = new Simulation(level1.def, { seed });
  const bots = Array.from({ length: count }, (_, i) => fighterBot(seed * 100 + i, difficulty));
  bots.forEach((_, id) => sim.addPlayer(id, { upgrades }));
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

  it('draw icicles that sometimes hit, without giving up fireballs', () => {
    const { sim, step } = match(4, 3);
    const casts = [0, 0];
    let hits = 0;
    const real = sim.step.bind(sim);
    sim.step = () => {
      const events = real();
      for (const e of events) {
        if (e.type === 'cast') casts[e.other]!++;
        if (e.type === 'explode' && e.other === SpellId.Icicles) hits++;
      }
      return events;
    };
    for (let t = 0; t < 60 * 60; t++) step();
    expect(casts[SpellId.Icicles]).toBeGreaterThan(15);
    expect(casts[SpellId.Fireball]).toBeGreaterThan(casts[SpellId.Icicles]!);
    expect(hits / casts[SpellId.Icicles]!).toBeGreaterThan(0.5);
    expect(hits / casts[SpellId.Icicles]!).toBeLessThan(4); // of 10
  });

  it('slam when over somebody, if they have it, and often hit', () => {
    const { sim, step } = match(4, 3, 'hard', [UpgradeId.Slam]);
    const real = sim.step.bind(sim);
    let slams = 0;
    const hit = new Set<string>();
    sim.step = () => {
      const events = real();
      for (const e of events) if (e.type === 'cast' && e.other === SpellId.Slam) slams++;
      for (const p of sim.state.players) for (const id of p.slamHits) hit.add(`${p.id}:${p.slamTick}:${id}`);
      return events;
    };
    for (let t = 0; t < 60 * 60; t++) step();
    expect(slams).toBeGreaterThan(6);
    expect(hit.size / slams).toBeGreaterThan(0.25);
  });

  it('do more damage the harder they are', () => {
    const damage = BOT_DIFFICULTIES.map((difficulty) => {
      let sum = 0;
      for (let seed = 1; seed <= 3; seed++) {
        const { sim, step } = match(4, seed, difficulty);
        const real = sim.step.bind(sim);
        sim.step = () => {
          const events = real();
          for (const e of events) if (e.type === 'hit') sum += e.value;
          return events;
        };
        for (let t = 0; t < 60 * 60; t++) step();
      }
      return sum;
    });
    expect(damage[1]).toBeGreaterThan(damage[0]! * 1.2);
    expect(damage[2]).toBeGreaterThan(damage[1]! * 1.2);
  });

  it('never draw when told not to shoot', () => {
    const brain = new BotBrain(5, { shoot: false });
    for (let i = 0; i < 1800; i++) {
      const f = brain.decide({ self: { x: i % 7, y: 0, mana: 1, canDash: false, icicles: { button: Button.Cast2, over: 45 } }, target: { x: 300, y: 0, vx: 1, vy: 0 } });
      expect(f.buttons & (Button.Cast1 | Button.Cast2)).toBe(0);
    }
  });

  it('aim near their target, and hold fire when told to or when nobody is close', () => {
    const casts = (shoot: boolean, distance: number): number[] => {
      const brain = new BotBrain(5, { shoot, difficulty: 'hard' }), aims: number[] = [];
      for (let i = 0; i < 1800; i++) {
        const f = brain.decide({ self: { x: i % 7, y: 0, mana: 1, canDash: false, icicles: null }, target: { x: distance, y: 0, vx: 0, vy: 0 } });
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
