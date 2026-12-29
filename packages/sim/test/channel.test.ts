import { describe, expect, it } from 'vitest';
import {
  ARCANE_TORRENT as DEF, Button, DEFAULT_LOADOUT, DEFAULT_PLAYER_CONFIG as C, NEUTRAL_INPUT, ONE, SUBPX, SPELLS, Simulation, SpellId, UpgradeId as U, UPGRADES, fieldReach, makeConfig, px, rect,
  type MapDef, type PlayerState, type SimEvent,
} from '../src/index.js';
import { FLOOR_Y, flatMap, standing } from './fixtures.js';

const HOLD = Button.Cast2, IN = DEF.pulseTicks;
/** Middle of somebody standing on the floor, px. */
const BODY = FLOOR_Y / SUBPX - 18;

/** Player 0 stands at x = 400, the others where told. */
function setup(others: number[] = [], extra: MapDef['solids'] = [], opts: { sides?: number[]; upgrades?: number[]; maxHp?: number } = {}): Simulation {
  const sim = new Simulation(flatMap(extra, [400, ...others].map((x) => standing(x))), { config: { player: { spawnProtectTicks: 0, maxHp: opts.maxHp ?? C.maxHp }, loadout: [SpellId.Fireball, SpellId.ArcaneTorrent] } });
  [400, ...others].forEach((_, id) => sim.addPlayer(id, { ...(opts.sides ? { side: opts.sides[id]! } : {}), ...(id === 0 && opts.upgrades ? { upgrades: opts.upgrades } : {}) }));
  sim.step();
  return sim;
}
function hold(sim: Simulation, x: number, y: number, ticks: number, buttons: number = HOLD): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.setInput(0, { ...NEUTRAL_INPUT, buttons, pointX: x, pointY: y });
    out.push(...sim.step());
  }
  return out;
}
const hits = (events: SimEvent[]) => events.filter((e) => e.type === 'hit');

describe('Arcane Torrent', () => {
  it('is kept, but not in the game: nobody starts with it and nothing gives it', () => {
    expect(DEFAULT_LOADOUT).not.toContain(SpellId.ArcaneTorrent);
    expect(UPGRADES.flatMap((u) => u.effects.gives ?? [])).not.toContain(SpellId.ArcaneTorrent);
  });

  it('opens at the pointer, away from the caster, and stays there', () => {
    const sim = setup();
    hold(sim, 410, 282, 1); // straight up: the caster's middle is at 410, 582
    const f = { ...sim.state.fields[0]! };
    expect(f).toMatchObject({ owner: 0, x: 410 * SUBPX, y: 282 * SUBPX, dirX: 0, dirY: -ONE });
    hold(sim, 700, 500, 30);
    expect(sim.state.fields).toEqual([f]);
  });

  it('fills from its tip over a third of a second', () => {
    expect([0, 10, 20, 180].map((age) => fieldReach({ length: DEF.fieldLength }, DEF, age))).toEqual([0, px(90), px(180), px(180)]);
    // 595 is reached by the first pulse (108 px), 705 only by the second (180 px).
    const sim = setup([595, 705]);
    expect(hits(hold(sim, 560, BODY, 1 + IN)).map((e) => e.player)).toEqual([1]);
    expect(hits(hold(sim, 560, BODY, IN)).map((e) => e.player)).toEqual([1, 2]);
  });

  it('is a cone: narrow at its tip, 180 px wide at its far end, 180 px long', () => {
    /** Whether somebody whose middle is this far along and across is hit once it has filled. */
    const at = (along: number, across: number): boolean => {
      const sim = setup([1200]), p = sim.getPlayer(1) as PlayerState;
      hold(sim, 600, 300, 2 * IN); // up to just before the second pulse
      const f = sim.state.fields[0]!, x = f.x + (f.dirX * along - f.dirY * across) * SUBPX / ONE, y = f.y + (f.dirY * along + f.dirX * across) * SUBPX / ONE;
      Object.assign(p, { x: Math.round(x) - C.width / 2, y: Math.round(y) - C.height / 2, vx: 0, vy: 0 });
      return hits(hold(sim, 600, 300, 1)).length > 0;
    };
    expect([at(90, 0), at(175, 85), at(175, -85), at(15, 0)]).toEqual([true, true, true, true]);
    expect([at(210, 0), at(175, 130), at(175, -130), at(15, 40), at(15, -40), at(-30, 0)]).toEqual([false, false, false, false, false, false]);
  });

  it('hurts every 0.2 s, more each time up to 8, for 3 mana each, for 3 s at most, and then goes off', () => {
    const sim = setup([595], [], { maxHp: 1000 }), events = hold(sim, 560, BODY, DEF.channelTicks + 60);
    const all = hits(events);
    expect(all.map((e) => e.value)).toEqual([4, 5, 6, 7, ...Array<number>(11).fill(8), DEF.splashDamage]);
    expect(all[1]!.tick - all[0]!.tick).toBe(12);
    expect(events.filter((e) => e.type === 'cast')).toHaveLength(1); // still held: doesn't start again by itself
    expect(sim.state.fields).toEqual([]);
    const spent = setup();
    hold(spent, 560, BODY, 1 + 3 * IN);
    expect(spent.getPlayer(0)!.mana).toBe(C.maxMana - 4 * DEF.manaCost); // three pulses, and the next one
  });

  it('ends when the button is let go, and only then its cooldown begins', () => {
    const sim = setup();
    hold(sim, 560, BODY, 50);
    expect(sim.getPlayer(0)!.cooldown1).toBe(DEF.cooldownTicks);
    hold(sim, 560, BODY, 1, 0);
    expect(sim.state.fields).toEqual([]);
    expect(sim.getPlayer(0)!.cooldown1).toBe(DEF.cooldownTicks - 1);
    hold(sim, 560, BODY, DEF.cooldownTicks - 2);
    expect(sim.state.fields).toEqual([]);
    hold(sim, 560, BODY, 2);
    expect(sim.state.fields).toHaveLength(1);
  });

  it('starts over for whoever got out in between, and counts for each player by themself', () => {
    const sim = setup([595, 1500]), [, a, b] = sim.state.players as PlayerState[];
    const next = (): number[][] => hits(hold(sim, 560, BODY, IN)).map((e) => [e.player, e.value]);
    hold(sim, 560, BODY, 1);
    expect([next(), next()]).toEqual([[[1, 4]], [[1, 5]]]);
    b!.x = a!.x;
    expect(next()).toEqual([[1, 6], [2, 4]]);
    a!.x = px(1500);
    expect(next()).toEqual([[2, 5]]);
    a!.x = b!.x;
    expect(next()).toEqual([[1, 4], [2, 6]]);
  });

  describe('its blast', () => {
    /** Keeps it up for so long, lets go, and gives it time to go off. */
    const letGo = (ticks: number, buttons = 0, others = [640]): { sim: Simulation; blast: SimEvent[] } => {
      const sim = setup(others, [], { maxHp: 1000 });
      hold(sim, 560, BODY, 1 + ticks);
      return { sim, blast: hits(hold(sim, 560, BODY, 30, buttons)) };
    };

    it('comes 0.2 s after letting go, once it was kept up for 1 s', () => {
      expect(letGo(58).blast).toEqual([]);
      const { sim, blast } = letGo(59); // the tick that lets go is the 60th
      expect(blast.map((e) => e.value)).toEqual([DEF.splashDamage]);
      expect(blast[0]!.tick - 1 - 1 - 59 - 1).toBe(DEF.burstDelayTicks);
      expect(sim.state.fields).toEqual([]);
    });

    it('throws people away from the tip', () => {
      const { sim } = letGo(70, 0, [640]);
      expect(sim.getPlayer(1)!.x).toBeGreaterThan(px(660));
    });

    it('does not come when it is called off by moving or casting', () => {
      for (const buttons of [HOLD | Button.Right, HOLD | Button.Cast1]) {
        expect(letGo(100, buttons, [640]).blast.filter((e) => e.value === DEF.splashDamage)).toEqual([]);
      }
    });

    it('needs nothing more from the caster, who can run and shoot, unless they die', () => {
      const { sim, blast } = letGo(70, Button.Left);
      expect(blast.map((e) => e.value)).toContain(DEF.splashDamage);
      expect(sim.getPlayer(0)!.vx).toBeLessThan(0);
      const dead = setup([640]);
      hold(dead, 560, BODY, 70);
      hold(dead, 560, BODY, 2, 0);
      Object.assign(dead.getPlayer(0)!, { hp: 0, respawnTicks: 100 });
      expect(hits(hold(dead, 560, BODY, 30, 0))).toEqual([]);
    });

    it('comes by itself when the time or the mana is up', () => {
      const [all, dry] = [1, 2].map(() => setup([640], [], { maxHp: 1000 })) as [Simulation, Simulation];
      expect(hits(hold(all, 560, BODY, DEF.channelTicks + 30)).map((e) => e.value).slice(-2)).toEqual([8, 15]);
      (dry.getPlayer(0) as PlayerState).mana = 6 * DEF.manaCost;
      expect(hits(hold(dry, 560, BODY, 120)).map((e) => e.value)).toEqual([4, 5, 6, 7, 8, 8, 15]);
    });
  });

  it('ends when the mana runs out', () => {
    const sim = setup();
    (sim.getPlayer(0) as PlayerState).mana = 2 * DEF.manaCost;
    hold(sim, 560, BODY, 1 + IN);
    expect(sim.state.fields).toHaveLength(1);
    hold(sim, 560, BODY, IN);
    expect(sim.state.fields).toEqual([]);
  });

  it.each(['Left', 'Right', 'Up', 'Down', 'Jump', 'Levitate', 'Dash'] as const)('is called off by pressing %s, which works at once', (key) => {
    const sim = setup();
    hold(sim, 560, BODY, 20);
    hold(sim, 560, BODY, 1, HOLD | Button[key]);
    expect(sim.state.fields).toEqual([]);
    const { vx, vy } = sim.getPlayer(0)!;
    if (key !== 'Up' && key !== 'Down' && key !== 'Levitate') expect(vx !== 0 || vy !== 0).toBe(true);
  });

  it('stops whoever starts it on the run, and lets them run on afterwards', () => {
    const sim = setup();
    hold(sim, 560, BODY, 30, Button.Right);
    expect(sim.getPlayer(0)!.vx).toBe(C.maxRunSpeed);
    hold(sim, 800, BODY, 30, Button.Right | HOLD);
    expect(sim.state.fields).toHaveLength(1);
    expect(sim.getPlayer(0)!.vx).toBe(0);
    hold(sim, 800, BODY, 30, Button.Right);
    expect(sim.getPlayer(0)!.vx).toBe(C.maxRunSpeed);
  });

  it('is called off by casting something else, but not by a button held since before', () => {
    const sim = setup();
    hold(sim, 560, BODY, 20);
    hold(sim, 560, BODY, 1, HOLD | Button.Cast1);
    expect(sim.state.fields).toEqual([]);
    expect(sim.state.projectiles).toHaveLength(1);

    const held = setup();
    hold(held, 560, BODY, 1, Button.Cast1);
    hold(held, 560, BODY, 60, Button.Cast1 | HOLD);
    expect(held.state.fields).toHaveLength(1);
    expect(held.state.projectiles.length).toBeLessThanOrEqual(1);
    hold(held, 560, BODY, 1); // let go of the first...
    hold(held, 560, BODY, 1, Button.Cast1 | HOLD); // ...and pressed again
    expect(held.state.fields).toEqual([]);
  });

  it('is called off by starting to draw', () => {
    const sim = setup([], [], { upgrades: [U.Icicles] });
    hold(sim, 560, BODY, 20);
    hold(sim, 560, BODY, 1, HOLD | Button.Cast3);
    expect(sim.state.fields).toEqual([]);
    expect(sim.state.strokes).toHaveLength(1);
  });

  it('ends with its caster', () => {
    const dead = setup();
    hold(dead, 560, BODY, 20);
    Object.assign(dead.getPlayer(0)!, { hp: 0, respawnTicks: 100 });
    hold(dead, 560, BODY, 1);
    expect(dead.state.fields).toEqual([]);
    const gone = setup([700]);
    hold(gone, 560, BODY, 20);
    gone.removePlayer(0);
    expect(gone.state.fields).toEqual([]);
  });

  it('leaves its caster and allies alone, and hits several at once', () => {
    const sim = setup([595, 600, 605], [], { sides: [0, 0, 1, 1] });
    expect(hits(hold(sim, 560, BODY, 1 + IN)).map((e) => e.player)).toEqual([2, 3]);
    const own = setup();
    expect(hits(hold(own, 405, BODY, 1 + 2 * IN))).toEqual([]);
  });

  it('acts on where people are now, whatever the caster claims to see', () => {
    const sim = setup([595]);
    hold(sim, 560, BODY, IN);
    (sim.getPlayer(1) as PlayerState).x = px(900);
    sim.setInput(0, { ...NEUTRAL_INPUT, buttons: HOLD, viewDelay: 200, pointX: 560, pointY: BODY });
    expect(hits([...sim.step()])).toEqual([]);
  });

  it('cannot be placed out of range or behind a wall, but reaches through a thin one like a blast', () => {
    const far = setup();
    hold(far, 410, -9000, 1);
    expect(far.state.fields[0]!.y).toBe((582 - 500) * SUBPX);

    const wall = [rect(px(560), px(300), px(20), px(300))];
    const behind = setup([590, 780], wall);
    const events = hold(behind, 690, BODY, 1 + 2 * IN);
    const tip = behind.state.fields[0]!.x / SUBPX;
    expect(tip).toBeGreaterThan(550);
    expect(tip).toBeLessThan(560);
    expect(hits(events).map((e) => e.player)).toEqual([1, 1]);
  });

  it('works with the pointer on the caster: along their aim', () => {
    const sim = setup();
    sim.setInput(0, { ...NEUTRAL_INPUT, buttons: HOLD, aim: 1024, pointX: 410, pointY: BODY });
    sim.step();
    expect(sim.state.fields[0]).toMatchObject({ dirX: 0, dirY: ONE });
  });

  it('survives snapshots, and refuses broken ones', () => {
    const a = setup([595]), b = setup([595]);
    for (let t = 0; t < 60; t++) {
      a.setInput(0, { ...NEUTRAL_INPUT, buttons: HOLD, pointX: 560, pointY: BODY });
      b.restore(a.snapshot());
      a.step();
      b.step();
      expect(b.hash()).toBe(a.hash());
    }
    expect(a.state.fields).toHaveLength(1);
    expect(() => b.restore(a.snapshot().slice(0, -1))).toThrow(RangeError);
  });

  it('rejects definitions the sim could not run', () => {
    for (const o of [{ pulseTicks: 0 }, { growTicks: 0 }, { channelTicks: 5 }, { fieldLength: 0 }, { fieldWidth: 0 }, { range: -1 }, { rampSteps: -1 }, { burstDelayTicks: -1 }]) {
      expect(() => makeConfig({ spells: SPELLS.map((s) => (s === DEF ? { ...DEF, ...o } : s)) })).toThrow(RangeError);
    }
  });
});
