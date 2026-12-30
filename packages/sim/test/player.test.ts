import { describe, expect, it } from 'vitest';
import { AIM_STEPS, Button, DEFAULT_PLAYER_CONFIG as C, px, rect, type SimEvent } from '../src/index.js';
import { FLOOR_Y, PLAYER_H, flatMap, hold, makeSim, press, standing } from './fixtures.js';

const { Left, Right, Down, Jump, Levitate, Dash } = Button;

function collect(sim: ReturnType<typeof makeSim>, ticks: number): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) all.push(...sim.step());
  return all;
}

describe('falling and landing', () => {
  it('lands exactly on the floor and stays grounded', () => {
    const sim = makeSim(flatMap([], [{ x: px(100), y: px(300) }]));
    sim.addPlayer(0);
    const events = collect(sim, 120);
    const p = sim.getPlayer(0)!;
    expect(p.y + PLAYER_H).toBe(FLOOR_Y);
    expect(p.grounded).toBe(1);
    expect(p.vy).toBe(0);
    expect(events.filter((e) => e.type === 'land')).toHaveLength(1);
  });
});

describe('running', () => {
  it('crosses tile seams without snagging', () => {
    const sim = makeSim(flatMap());
    sim.addPlayer(0);
    sim.setInput(0, press(Right));
    let lastX = sim.getPlayer(0)!.x;
    for (let t = 0; t < 200; t++) {
      sim.step();
      const p = sim.getPlayer(0)!;
      expect(p.grounded).toBe(1);
      expect(p.y + PLAYER_H).toBe(FLOOR_Y);
      expect(p.x).toBeGreaterThan(lastX);
      lastX = p.x;
    }
    expect(sim.getPlayer(0)!.vx).toBe(C.maxRunSpeed);
  });

  it('stops at a wall', () => {
    const sim = makeSim(flatMap([rect(px(300), px(500), px(20), px(100))]));
    sim.addPlayer(0);
    hold(sim, 0, Right, 120);
    const p = sim.getPlayer(0)!;
    expect(p.x + C.width).toBe(px(300));
    expect(p.vx).toBe(0);
  });

  it('decelerates to a stop when input is released', () => {
    const sim = makeSim(flatMap());
    sim.addPlayer(0);
    hold(sim, 0, Right, 60);
    hold(sim, 0, 0, 30);
    expect(sim.getPlayer(0)!.vx).toBe(0);
  });
});

describe('slopes', () => {
  // 45° ramp from (300, floor) up to a plateau 150px high.
  const ramp = [
    { verts: [px(300), FLOOR_Y, px(450), FLOOR_Y - px(150), px(450), FLOOR_Y] },
    rect(px(450), FLOOR_Y - px(150), px(1000), px(150)),
  ];
  // ~60° slope, too steep to walk.
  const steep = [{ verts: [px(300), FLOOR_Y, px(400), FLOOR_Y - px(173), px(400), FLOOR_Y] }];

  it('walks up a 45° ramp staying grounded', () => {
    const sim = makeSim(flatMap(ramp));
    sim.addPlayer(0);
    sim.setInput(0, press(Right));
    for (let t = 0; t < 150; t++) {
      sim.step();
      expect(sim.getPlayer(0)!.grounded).toBe(1);
    }
    const p = sim.getPlayer(0)!;
    expect(p.y + PLAYER_H).toBe(FLOOR_Y - px(150));
    expect(p.x).toBeGreaterThan(px(450));
  });

  it('walks down a 45° ramp staying grounded', () => {
    const sim = makeSim(flatMap(ramp, [standing(600, FLOOR_Y - px(150))]));
    sim.addPlayer(0);
    sim.setInput(0, press(Left));
    for (let t = 0; t < 150; t++) {
      sim.step();
      expect(sim.getPlayer(0)!.grounded).toBe(1);
    }
    const p = sim.getPlayer(0)!;
    expect(p.y + PLAYER_H).toBe(FLOOR_Y);
    expect(p.x).toBeLessThan(px(300));
  });

  it('cannot walk up a steep slope', () => {
    const sim = makeSim(flatMap(steep));
    sim.addPlayer(0);
    hold(sim, 0, Right, 180);
    const p = sim.getPlayer(0)!;
    expect(p.y + PLAYER_H).toBeGreaterThan(FLOOR_Y - px(20));
    expect(p.x + C.width).toBeLessThanOrEqual(px(320));
  });

  it('slides off a steep slope', () => {
    const sim = makeSim(flatMap(steep, [{ x: px(360), y: FLOOR_Y - px(200) }]));
    sim.addPlayer(0);
    hold(sim, 0, 0, 180);
    const p = sim.getPlayer(0)!;
    expect(p.y + PLAYER_H).toBe(FLOOR_Y);
    expect(p.x + C.width).toBeLessThanOrEqual(px(300));
  });
});

describe('jumping', () => {
  function peakHeight(holdTicks: number): number {
    // Hold-jump levitation off: these test the plain jump arc.
    const sim = makeSim(flatMap(), { config: { player: { jumpHoldLevitates: 0 } } });
    sim.addPlayer(0);
    sim.step();
    const start = sim.getPlayer(0)!.y;
    sim.setInput(0, press(Jump));
    let minY = start;
    for (let t = 0; t < 90; t++) {
      if (t === holdTicks) sim.setInput(0, press(0));
      sim.step();
      minY = Math.min(minY, sim.getPlayer(0)!.y);
    }
    expect(sim.getPlayer(0)!.grounded).toBe(1);
    return start - minY;
  }

  it('reaches roughly v²/2g when holding jump', () => {
    const expected = (C.jumpSpeed * C.jumpSpeed) / (2 * C.gravity);
    const h = peakHeight(90);
    expect(h).toBeGreaterThan(expected * 0.9);
    expect(h).toBeLessThan(expected * 1.1);
  });

  it('jumps lower when released early', () => {
    expect(peakHeight(1)).toBeLessThan(peakHeight(90) * 0.6);
  });

  it('allows a jump within coyote time after leaving a ledge', () => {
    const ledge = { solids: [rect(0, FLOOR_Y, px(200), px(40))], spawns: [standing(150)] };
    const run = (lateTicks: number): boolean => {
      const sim = makeSim(ledge);
      sim.addPlayer(0);
      sim.setInput(0, press(Right));
      sim.step();
      while (sim.getPlayer(0)!.grounded) sim.step();
      for (let i = 0; i < lateTicks; i++) sim.step();
      sim.setInput(0, press(Right | Jump));
      return sim.step().some((e) => e.type === 'jump');
    };
    expect(run(C.coyoteTicks - 2)).toBe(true);
    expect(run(C.coyoteTicks + 2)).toBe(false);
  });

  it('buffers a jump pressed just before landing', () => {
    const sim = makeSim(flatMap([], [{ x: px(100), y: px(300) }]));
    sim.addPlayer(0);
    const p = (): { y: number; vy: number } => sim.getPlayer(0)!;
    // Step until about 3 ticks above the floor.
    while (p().y + PLAYER_H + p().vy * 3 < FLOOR_Y) sim.step();
    sim.setInput(0, press(Jump));
    const events = collect(sim, C.jumpBufferTicks);
    expect(events.map((e) => e.type)).toContain('jump');
  });
});

describe('one-way platforms', () => {
  const platform = rect(px(80), px(540), px(100), px(10), { oneWay: true });

  it('can be jumped through from below and stood on', () => {
    const sim = makeSim(flatMap([platform]));
    sim.addPlayer(0);
    hold(sim, 0, Jump, 40);
    hold(sim, 0, 0, 60);
    const p = sim.getPlayer(0)!;
    expect(p.y + PLAYER_H).toBe(px(540));
    expect(p.grounded).toBe(1);
  });

  it('can be dropped through with down + jump', () => {
    const sim = makeSim(flatMap([platform], [standing(100, px(540))]));
    sim.addPlayer(0);
    hold(sim, 0, 0, 5);
    expect(sim.getPlayer(0)!.grounded).toBe(1);
    hold(sim, 0, Down | Jump, 1);
    hold(sim, 0, 0, 60);
    expect(sim.getPlayer(0)!.y + PLAYER_H).toBe(FLOOR_Y);
  });

  it('does not block sideways movement', () => {
    const wallish = rect(px(200), px(560), px(10), px(40), { oneWay: true });
    const sim = makeSim(flatMap([wallish]));
    sim.addPlayer(0);
    hold(sim, 0, Right, 60);
    expect(sim.getPlayer(0)!.x).toBeGreaterThan(px(210));
  });
});

describe('levitation and mana', () => {
  it('slows falling, drains mana, then stops when empty', () => {
    const sim = makeSim(flatMap([], [{ x: px(100), y: px(-2000) }]));
    sim.addPlayer(0);
    hold(sim, 0, Levitate, 10);
    const p = sim.getPlayer(0)!;
    expect(p.vy).toBeLessThanOrEqual(0);
    expect(p.mana).toBe(C.maxMana - 10 * C.levitateDrainPerTick);
    const ticksToEmpty = Math.ceil(C.maxMana / C.levitateDrainPerTick);
    hold(sim, 0, Levitate, ticksToEmpty);
    expect(sim.getPlayer(0)!.mana).toBeLessThan(C.levitateDrainPerTick);
    hold(sim, 0, Levitate, 20);
    expect(sim.getPlayer(0)!.vy).toBeGreaterThan(0);
  });

  /** Jumps, holds Jump for `ticks`, returns the highest point reached (smallest y) and mana left. */
  function holdJump(jumpHoldLevitates: number, ticks: number): { peak: number; mana: number; startY: number } {
    const sim = makeSim(flatMap(), { config: { player: { jumpHoldLevitates } } });
    sim.addPlayer(0);
    sim.step();
    const startY = sim.getPlayer(0)!.y;
    let peak = startY;
    sim.setInput(0, press(Jump));
    for (let i = 0; i < ticks; i++) {
      sim.step();
      peak = Math.min(peak, sim.getPlayer(0)!.y);
    }
    return { peak, mana: sim.getPlayer(0)!.mana, startY };
  }

  it('holding jump after the peak levitates upward', () => {
    const plain = holdJump(0, 120);
    const lev = holdJump(1, 120);
    expect(plain.mana).toBe(C.maxMana);
    expect(lev.mana).toBeLessThan(C.maxMana);
    // Keeps climbing well past the plain jump's peak.
    expect(plain.peak - lev.peak).toBeGreaterThan(px(100));
  });

  it('does not spend mana while the jump still rises too fast for levitation', () => {
    const riseTicks = Math.floor((C.jumpSpeed + C.jumpHoldFromVy) / C.gravity) - 1;
    expect(holdJump(1, riseTicks).mana).toBe(C.maxMana);
  });

  it('flows from the jump into levitation without sagging at the top', () => {
    const sim = makeSim(flatMap());
    sim.addPlayer(0);
    sim.step();
    sim.setInput(0, press(Jump));
    let slowest = -Infinity;
    for (let i = 0; i < 60; i++) {
      sim.step();
      slowest = Math.max(slowest, sim.getPlayer(0)!.vy);
    }
    // Never slows below levitation's rise speed by more than one tick of gravity.
    expect(slowest).toBeLessThanOrEqual(C.levitateTargetVy + C.gravity);
    expect(sim.getPlayer(0)!.levitating).toBe(1);
  });

  it('carries the speed of a jump and of a dash, easing down to its own', () => {
    const jump = makeSim(flatMap());
    jump.addPlayer(0);
    jump.step();
    hold(jump, 0, Jump, 6);
    const rise = jump.getPlayer(0)!.vy;
    expect(rise).toBeLessThan(C.levitateTargetVy);
    hold(jump, 0, Levitate, 10);
    expect(jump.getPlayer(0)!.vy).toBe(rise + 10 * C.levitateRiseDrag);
    hold(jump, 0, Levitate, 40);
    expect(jump.getPlayer(0)!.vy).toBe(C.levitateTargetVy);

    const after = (buttons: number): number => { // speed a quarter of a second after an air dash
      const sim = makeSim(flatMap([], [{ x: px(100), y: px(100) }]));
      sim.addPlayer(0);
      hold(sim, 0, Right | Dash, 1);
      hold(sim, 0, Right, C.dashTicks - 1);
      hold(sim, 0, buttons, 15);
      return sim.getPlayer(0)!.vx;
    };
    expect(after(Right | Levitate)).toBeGreaterThan(after(Right) + 12 * (C.airDecel - C.levitateDrag));
    expect(after(Right | Levitate)).toBeLessThan(C.dashSpeed);
  });

  it('makes a sideways boost last, from the moment Jump is held for it', () => {
    const boosted = (buttons: number): number => { // speed 0.75 s after being thrown forward and up, faster than levitation takes over
      const sim = makeSim(flatMap([], [{ x: px(100), y: px(-1000) }]));
      sim.addPlayer(0);
      Object.assign(sim.getPlayer(0)!, { vx: 2 * C.maxRunSpeed, vy: -2 * C.jumpSpeed });
      hold(sim, 0, buttons, 45);
      return sim.getPlayer(0)!.vx;
    };
    const kept = 2 * C.maxRunSpeed - 45 * C.levitateDrag;
    expect(boosted(Right | Jump)).toBe(kept);
    expect(boosted(Right | Levitate)).toBeGreaterThanOrEqual(kept - C.airDecel);
    expect(boosted(Right)).toBe(C.maxRunSpeed);
    expect(boosted(Jump)).toBeLessThan(kept); // only for those who keep going that way
  });

  it('the levitate button rises too, and releasing it falls', () => {
    const sim = makeSim(flatMap());
    sim.addPlayer(0);
    sim.step();
    const y0 = sim.getPlayer(0)!.y;
    hold(sim, 0, Jump, 1);
    hold(sim, 0, Levitate, 60);
    const high = sim.getPlayer(0)!.y;
    expect(y0 - high).toBeGreaterThan(px(150));
    expect(sim.getPlayer(0)!.levitating).toBe(1);
    hold(sim, 0, 0, 30);
    expect(sim.getPlayer(0)!.levitating).toBe(0);
    expect(sim.getPlayer(0)!.vy).toBeGreaterThan(0);
  });

  it('regenerates after the delay', () => {
    const sim = makeSim(flatMap(), { config: { player: { dashManaCost: 2500 } } });
    sim.addPlayer(0);
    hold(sim, 0, Dash, 1);
    const after = sim.getPlayer(0)!.mana;
    hold(sim, 0, 0, C.manaRegenDelayTicks);
    expect(sim.getPlayer(0)!.mana).toBe(after);
    hold(sim, 0, 0, 10);
    expect(sim.getPlayer(0)!.mana).toBe(after + 10 * C.manaRegenPerTick);
  });
});

describe('dash', () => {
  it('moves at dash speed for its duration and costs mana', () => {
    const sim = makeSim(flatMap());
    sim.addPlayer(0);
    sim.step();
    const x0 = sim.getPlayer(0)!.x;
    hold(sim, 0, Right | Dash, C.dashTicks);
    const p = sim.getPlayer(0)!;
    expect(p.x - x0).toBe(C.dashSpeed * C.dashTicks);
    expect(p.mana).toBe(C.maxMana - C.dashManaCost);
  });

  it('does not hold up mana regeneration when it is free', () => {
    const sim = makeSim(flatMap(), { config: { player: { dashManaCost: 0 } } });
    sim.addPlayer(0);
    sim.step();
    (sim.getPlayer(0)! as { mana: number }).mana = 0;
    hold(sim, 0, Right | Dash, 5);
    expect(sim.getPlayer(0)!.dashTicks).toBeGreaterThan(0);
    expect(sim.getPlayer(0)!.mana).toBe(5 * C.manaRegenPerTick);
  });

  it('respects cooldown and needs a fresh press', () => {
    const sim = makeSim(flatMap());
    sim.addPlayer(0);
    sim.setInput(0, press(Dash));
    const held = collect(sim, C.dashCooldownTicks + 10);
    expect(held.filter((e) => e.type === 'dash')).toHaveLength(1);

    const sim2 = makeSim(flatMap());
    sim2.addPlayer(0);
    hold(sim2, 0, Dash, 1);
    hold(sim2, 0, 0, 1);
    sim2.setInput(0, press(Dash));
    expect(sim2.step().some((e) => e.type === 'dash')).toBe(false);
  });

  it('dashes diagonally up and ignores gravity while dashing', () => {
    const sim = makeSim(flatMap());
    sim.addPlayer(0);
    sim.step();
    const { x, y } = sim.getPlayer(0)!;
    hold(sim, 0, Right | Button.Up | Dash, C.dashTicks);
    const p = sim.getPlayer(0)!;
    const diag = Math.trunc((C.dashSpeed * 46341) / 65536);
    expect(p.x - x).toBe(diag * C.dashTicks);
    expect(y - p.y).toBe(diag * C.dashTicks);
  });

  const speedOf = (p: { vx: number; vy: number }): number => Math.hypot(p.vx, p.vy);

  it('bends its path gradually mid-dash, without losing speed', () => {
    const sim = makeSim(flatMap([], [standing(1000)]));
    sim.addPlayer(0);
    sim.step();
    hold(sim, 0, Right | Dash, 5);
    const angles: number[] = [];
    for (let i = 0; i < 6; i++) {
      hold(sim, 0, Button.Up, 1);
      const p = sim.getPlayer(0)!;
      expect(Math.abs(speedOf(p) - C.dashSpeed)).toBeLessThan(4);
      angles.push((Math.atan2(-p.vy, p.vx) * 180) / Math.PI);
    }
    const perTick = (C.dashTurn / AIM_STEPS) * 360;
    angles.forEach((a, i) => expect(Math.abs(a - perTick * (i + 1))).toBeLessThan(0.5));
    expect(perTick * C.dashTicks).toBeGreaterThan(90); // a right angle fits into one dash
  });

  it('reverses along the same line', () => {
    const sim = makeSim(flatMap([], [standing(1000)]));
    sim.addPlayer(0);
    sim.step();
    hold(sim, 0, Right | Dash, 5);
    const y = sim.getPlayer(0)!.y;
    hold(sim, 0, Left, 1);
    expect(sim.getPlayer(0)!.vx).toBe(C.dashSpeed - C.dashAccel);
    hold(sim, 0, Left, Math.ceil((2 * C.dashSpeed) / C.dashAccel));
    expect(sim.getPlayer(0)!.vx).toBe(-C.dashSpeed);
    expect(sim.getPlayer(0)!.y).toBe(y);
  });

  it('cannot fully turn around in the air at once, but can by the end of the dash', () => {
    const sim = makeSim(flatMap([], [{ x: px(1000), y: px(-2000) }]));
    sim.addPlayer(0);
    hold(sim, 0, Right | Dash, 1);
    hold(sim, 0, Left, 8);
    expect(sim.getPlayer(0)!.vx).toBeGreaterThan(0);
    hold(sim, 0, Left, C.dashTicks - 9);
    expect(sim.getPlayer(0)!.vx).toBe(-C.dashSpeed);
  });

  it('dashes along the floor when down is held on the ground', () => {
    const sim = makeSim(flatMap());
    sim.addPlayer(0);
    sim.step();
    hold(sim, 0, Right | Down | Dash, 5);
    expect(sim.getPlayer(0)!.vx).toBe(C.dashSpeed);
  });

  /** Dashes right, then holds `after`; returns ticks from the dash's end until back at run speed. */
  function coastTicks(start: { x: number; y: number }, after: number): number {
    const sim = makeSim(flatMap([], [start]));
    sim.addPlayer(0);
    sim.step();
    hold(sim, 0, Right | Dash, C.dashTicks);
    expect(sim.getPlayer(0)!.vx).toBe(C.dashSpeed);
    let n = 0;
    while (sim.getPlayer(0)!.vx > C.maxRunSpeed) {
      hold(sim, 0, after, 1);
      n++;
    }
    return n;
  }

  it('keeps half of its extra sideways speed when it ends, and all of its rise', () => {
    const end = (buttons: number) => {
      const sim = makeSim(flatMap([], [{ x: px(100), y: px(-2000) }]));
      sim.addPlayer(0);
      sim.step();
      hold(sim, 0, buttons | Dash, C.dashTicks);
      const before = { ...sim.getPlayer(0)! };
      hold(sim, 0, buttons, 1);
      return { before, after: sim.getPlayer(0)! };
    };
    const half = C.maxRunSpeed + Math.trunc((C.dashSpeed - C.maxRunSpeed) / 2);
    expect(end(Right).after.vx).toBe(half - C.airDecel);
    expect(end(Left).after.vx).toBe(-half + C.airDecel);
    const up = end(Button.Up);
    expect(up.after.vy).toBe(up.before.vy + C.gravity);
  });

  it('carries its speed into the air, fading slowly, but loses it fast on the ground', () => {
    const inAir = { x: px(100), y: px(-2000) };
    const extra = Math.trunc(((C.dashSpeed - C.maxRunSpeed) * C.dashCarryPct) / 100);
    expect(coastTicks(inAir, Right)).toBe(Math.ceil(extra / C.airDecel));
    // Holding forward never brakes harder than letting go; pulling back does.
    expect(coastTicks(inAir, 0)).toBe(coastTicks(inAir, Right));
    expect(coastTicks(inAir, Left)).toBeLessThan(coastTicks(inAir, Right));
    expect(coastTicks(standing(100), Right)).toBe(Math.ceil(extra / C.groundDecel));
  });

  it('eases a downward dash that is faster than the fall limit back to it', () => {
    const maxFallSpeed = C.dashSpeed - 5 * C.airDecel, sim = makeSim(flatMap([], [{ x: px(100), y: px(-3000) }]), { config: { player: { maxFallSpeed } } });
    sim.addPlayer(0);
    hold(sim, 0, Down | Dash, C.dashTicks);
    expect(sim.getPlayer(0)!.vy).toBe(C.dashSpeed);
    hold(sim, 0, 0, 1);
    expect(sim.getPlayer(0)!.vy).toBe(C.dashSpeed - C.airDecel);
    hold(sim, 0, 0, 30);
    expect(sim.getPlayer(0)!.vy).toBe(maxFallSpeed);
  });

  it('keeps its direction when nothing is held mid-dash', () => {
    const sim = makeSim(flatMap([], [standing(300)]));
    sim.addPlayer(0);
    sim.step();
    hold(sim, 0, Right | Dash, 1);
    hold(sim, 0, 0, 10);
    expect(sim.getPlayer(0)!.vx).toBe(C.dashSpeed);
    expect(sim.getPlayer(0)!.vy).toBe(0);
  });

  it('cannot dash without enough mana', () => {
    const sim = makeSim(flatMap(), { config: { player: { dashManaCost: C.maxMana + 1 } } });
    sim.addPlayer(0);
    sim.setInput(0, press(Dash));
    expect(sim.step().some((e) => e.type === 'dash')).toBe(false);
    expect(sim.getPlayer(0)!.mana).toBe(C.maxMana);
  });
});

describe('moving platforms', () => {
  it('carries a rider horizontally', () => {
    const mover = rect(px(100), px(400), px(120), px(16), {
      path: { points: [[0, 0], [px(240), 0]], segmentTicks: [120, 120] },
    });
    const sim = makeSim(flatMap([mover], [standing(150, px(400))]));
    sim.addPlayer(0);
    hold(sim, 0, 0, 2);
    const x0 = sim.getPlayer(0)!.x;
    const off0 = sim.collider.offsetX(sim.map.staticCount);
    hold(sim, 0, 0, 60);
    const moved = sim.collider.offsetX(sim.map.staticCount) - off0;
    expect(moved).toBeGreaterThan(0);
    expect(sim.getPlayer(0)!.x - x0).toBe(moved);
    expect(sim.getPlayer(0)!.grounded).toBe(1);
  });

  it('carries a rider up and down', () => {
    const lift = rect(px(100), px(500), px(120), px(16), {
      path: { points: [[0, 0], [0, px(-200)]], segmentTicks: [60, 60] },
    });
    const sim = makeSim(flatMap([lift], [standing(150, px(500))]));
    sim.addPlayer(0);
    const i = sim.map.staticCount;
    for (let t = 0; t < 240; t++) {
      sim.step();
      const p = sim.getPlayer(0)!;
      expect(p.y + PLAYER_H).toBe(px(500) + sim.collider.offsetY(i));
      expect(p.grounded).toBe(1);
    }
  });

  it('pushes a standing player and crushes against a wall', () => {
    const pusher = rect(px(300), px(500), px(40), px(100), {
      path: { points: [[0, 0], [px(-300), 0]], segmentTicks: [120, 120] },
    });
    const sim = makeSim(flatMap([pusher], [standing(150)]));
    sim.addPlayer(0);
    const types: string[] = [];
    for (let t = 0; t < 120; t++) {
      types.push(...sim.step().map((e) => e.type));
      const p = sim.getPlayer(0)!;
      const left = px(300) + sim.collider.offsetX(sim.map.staticCount);
      if (!types.includes('crushed')) expect(p.x + C.width).toBeLessThanOrEqual(left);
    }
    expect(types).toContain('crushed');
  });
});
