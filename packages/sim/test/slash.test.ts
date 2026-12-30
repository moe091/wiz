import { describe, expect, it } from 'vitest';
import {
  AIM_STEPS, Button, DEFAULT_LOADOUT, FIREBALL, NEUTRAL_INPUT, chargedSpell, SLASH as DEF, SLAM, SUBPX, Simulation, SpellId, StatusId, UpgradeId, giveStatus, px, readState, rect, statusOf, writeState,
  type MapDef, type PlayerState, type ProjectileState, type SimEvent,
} from '../src/index.js';
import { FLOOR_Y, flatMap, standing } from './fixtures.js';

/** Player 0 stands at x = 400, the others where told. */
function setup(others: number[] = [], extra: MapDef['solids'] = [], sides?: number[]): Simulation {
  const all = [400, ...others], sim = new Simulation(flatMap(extra, all.map((x) => standing(x))), { config: { player: { spawnProtectTicks: 0 } } });
  all.forEach((_, id) => sim.addPlayer(id, sides ? { side: sides[id]! } : {}));
  sim.step();
  return sim;
}
/** Steps with these buttons held by a player, aiming right unless told otherwise. */
function run(sim: Simulation, ticks: number, buttons = 0, id = 0, aim = 0): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.setInput(id, { ...NEUTRAL_INPUT, buttons, aim });
    out.push(...sim.step());
  }
  return out;
}
/** Player 0 slashes; steps until it is over. */
const slash = (sim: Simulation, aim = 0): SimEvent[] => [...run(sim, 1, Button.Cast2, 0, aim), ...run(sim, DEF.castTicks + DEF.lifetimeTicks + 2, 0, 0, aim)];
const hits = (events: SimEvent[]) => events.filter((e) => e.type === 'hit').map((e) => [e.player, e.value]);
const player = (sim: Simulation, id: number): PlayerState => sim.getPlayer(id)! as PlayerState;
function shoot(sim: Simulation, q: Partial<ProjectileState>): void {
  (sim.state.projectiles as ProjectileState[]).push({ owner: 1, spawnTick: sim.tick, slot: 0, shot: 0, spell: SpellId.Fireball, x: 0, y: 0, vx: 0, vy: 0, age: 0, rewind: 0, charged: 0, hits: [], ...q });
}
/** A fireball from player 1 on its way to player 0, `gap` px in front of them. */
const incoming = (sim: Simulation, gap: number, more: Partial<ProjectileState> = {}): void =>
  shoot(sim, { x: player(sim, 0).x + px(10 + gap), y: player(sim, 0).y + px(12), vx: -px(9.5), ...more });

describe('Slash', () => {
  it('is what everybody starts with in the second slot', () => {
    expect(DEFAULT_LOADOUT).toEqual([SpellId.Fireball, SpellId.Slash]);
  });

  it('leaves after the swing, reaches 165 px and not further, for 20 damage', () => {
    const sim = setup();
    run(sim, 1, Button.Cast2);
    run(sim, DEF.castTicks - 1);
    expect(sim.state.projectiles).toHaveLength(0);
    run(sim, 1);
    expect(sim.state.projectiles).toHaveLength(1);
    // From the middle of the caster to the edge of the other.
    expect(hits(slash(setup([400 + 10 + 160])))).toEqual([[1, 20]]);
    expect(hits(slash(setup([400 + 10 + 175])))).toEqual([]);
    expect(player(sim, 0).cooldown1).toBeGreaterThan(5.8 * 60);
  });

  it('reaches as far from a caster who runs', () => {
    const reach = (vx: number): number => {
      const sim = setup();
      let far = 0;
      run(sim, 1, Button.Cast2);
      for (let i = 0; i < 20; i++) {
        player(sim, 0).vx = px(vx);
        run(sim, 1, vx > 0 ? Button.Right : 0);
        for (const q of sim.state.projectiles) far = Math.max(far, (q.x - player(sim, 0).x) / SUBPX);
      }
      return far;
    };
    expect(Math.abs(reach(3.4) - reach(0))).toBeLessThan(5);
  });

  it('goes through everybody, hitting each of them once, but not through walls or into allies', () => {
    expect(hits(slash(setup([450, 480, 510])))).toEqual([[1, 20], [2, 20], [3, 20]]);
    expect(hits(slash(setup([450, 480], [], [1, 1, 2])))).toEqual([[2, 20]]);
    const wall = rect(px(450), FLOOR_Y - px(200), px(10), px(200));
    expect(hits(slash(setup([500], [wall])))).toEqual([]);
  });

  it('stops its victim dead, who then can not run, jump, dash or slam for 0.5 s, but can cast', () => {
    const sim = setup([460]), v = player(sim, 1);
    run(sim, 1, Button.Cast2);
    v.vx = -px(8);
    v.dashTicks = 0;
    while (!statusOf(v, StatusId.Staggered)) run(sim, 1);
    expect([v.vx, v.vy, v.dashTicks]).toEqual([0, 0, 0]);
    const x = v.x, y = v.y;
    let ticks = 0;
    while (statusOf(v, StatusId.Staggered)) {
      run(sim, 1, ticks % 2 ? Button.Right | Button.Jump | Button.Dash | Button.Cast1 : Button.Right, 1);
      if (statusOf(v, StatusId.Staggered)) expect([v.x, v.y]).toEqual([x, y]);
      expect(++ticks).toBeLessThan(40);
    }
    expect(ticks).toBeGreaterThanOrEqual(29);
    expect(ticks).toBeLessThanOrEqual(31);
    expect(v.cooldown0).toBeGreaterThan(0);
    run(sim, 10, Button.Right, 1); // a key still held works again
    expect(v.vx).toBeGreaterThan(0);
  });

  it('stops a dash in the air, after which they fall; somebody staggered can still be pushed', () => {
    const sim = setup([460]), v = player(sim, 1);
    v.y -= px(30);
    run(sim, 1, Button.Dash | Button.Right, 1);
    expect(v.dashTicks).toBeGreaterThan(0);
    shoot(sim, { owner: 0, spell: SpellId.Slash, x: v.x + px(10), y: v.y + px(18), vx: px(11) });
    run(sim, 1);
    expect([v.vx, v.dashTicks]).toEqual([0, 0]);
    run(sim, 3);
    expect(v.vy).toBeGreaterThan(0);
    v.vx = px(5);
    const x = v.x;
    run(sim, 2);
    expect(v.x).toBeGreaterThan(x);
  });

  it('does nothing to somebody under the shield of a slam', () => {
    const sim = setup([460]), v = player(sim, 1);
    giveStatus(v, { status: StatusId.Immune, ticks: SLAM.immuneTicks || 60, power: 1 }, sim.tick);
    expect(hits(slash(sim))).toEqual([]);
    expect(statusOf(v, StatusId.Staggered)).toBeUndefined();
  });

  it('destroys fireballs without an explosion, and says which', () => {
    const sim = setup([1200]);
    run(sim, 1, Button.Cast2);
    run(sim, DEF.castTicks);
    incoming(sim, 60);
    const events = run(sim, 30);
    expect(events.filter((e) => e.type === 'explode' || e.type === 'hit')).toEqual([]);
    const { parried } = player(sim, 0);
    expect(events.filter((e) => e.type === 'parry').map((e) => [e.player, e.other, e.value])).toEqual([[0, ...parried]]);
    expect(player(sim, 0).hp).toBe(100);
    expect(player(sim, 0).parried).toHaveLength(2);
    expect(player(sim, 0).parried[0]).toBe(1);
    expect(readState(writeState(sim.state))).toEqual(sim.state);
    player(sim, 0).cooldown1 = 0;
    slash(sim);
    expect(player(sim, 0).parried).toEqual([]);
  });

  it('is ready again in half the time after a parry, however much it destroys', () => {
    /** Ticks from casting to being ready again, with so many fireballs in the way. */
    const cooldown = (fireballs: number): number => {
      const sim = setup([1200]);
      run(sim, 1, Button.Cast2);
      run(sim, DEF.castTicks);
      for (let shot = 0; shot < fireballs; shot++) incoming(sim, 60 + 5 * shot, { shot });
      let ticks = DEF.castTicks + 1;
      for (; player(sim, 0).cooldown1 > 0; ticks++) run(sim, 1);
      expect(player(sim, 0).parried).toHaveLength(2 * fireballs);
      return ticks;
    };
    const full = cooldown(0);
    expect(Math.abs(full - 360)).toBeLessThanOrEqual(1);
    expect([cooldown(1), cooldown(3)]).toEqual([full - 180, full - 180]);
  });

  describe('a parry charges', () => {
    /** Player 0 has just parried, and is ready to cast. */
    const charged = (others: number[] = []): Simulation => {
      const sim = setup([1200, ...others]);
      run(sim, 1, Button.Cast2);
      run(sim, DEF.castTicks);
      incoming(sim, 60);
      run(sim, 20);
      expect(statusOf(player(sim, 0), StatusId.Charged)).toBeDefined();
      return sim;
    };

    it('the next fireball: 30% faster, 15% bigger, 25% more damage, and only that one', () => {
      const c = chargedSpell(FIREBALL);
      expect([c.speed / FIREBALL.speed, c.size / FIREBALL.size, c.directDamage / FIREBALL.directDamage].map((x) => x.toFixed(2))).toEqual(['1.30', '1.15', '1.25']);
      expect([c.directDamage, c.splashDamage]).toEqual([25, 18]);
      const sim = charged([700]);
      const events = run(sim, 1, Button.Cast1);
      expect(sim.state.projectiles[0]).toMatchObject({ charged: 1 });
      expect(statusOf(player(sim, 0), StatusId.Charged)).toBeUndefined();
      expect(readState(writeState(sim.state))).toEqual(sim.state);
      events.push(...run(sim, 60));
      expect(hits(events)).toEqual([[2, 25]]);
      expect(events.find((e) => e.type === 'explode')).toMatchObject({ charged: true });
      events.length = 0;
      for (let i = 0; i < 90; i++) events.push(...run(sim, 1, i === 0 ? Button.Cast1 : 0));
      expect(events.filter((e) => e.type === 'explode').map((e) => e.charged)).toEqual([undefined]);
    });

    it('for as long as it takes, whatever else is cast, but not past death', () => {
      const sim = charged();
      run(sim, 60 * 30);
      slash(sim);
      expect(statusOf(player(sim, 0), StatusId.Charged)).toBeDefined();
      shoot(sim, { x: player(sim, 0).x, y: player(sim, 0).y });
      player(sim, 0).hp = 1;
      run(sim, 2);
      expect(player(sim, 0).respawnTicks).toBeGreaterThan(0);
      expect(statusOf(player(sim, 0), StatusId.Charged)).toBeUndefined();
    });

    it('all balls of a Split Fire', () => {
      const sim = charged();
      player(sim, 0).upgrades = [UpgradeId.SplitFire];
      run(sim, 1, Button.Cast1);
      expect(sim.state.projectiles.map((q) => q.charged)).toEqual([1, 1, 1]);
    });
  });

  it('has to be timed: too early or too late and the fireball hits', () => {
    /** The slash is pressed `lead` ticks before the fireball, 9.5 px a tick, would reach its caster. */
    const parries = (lead: number): boolean => {
      const sim = setup([1500]);
      incoming(sim, 20 + 9.5 * 24);
      run(sim, 24 - lead);
      slash(sim);
      run(sim, 40);
      return player(sim, 0).hp === 100;
    };
    const window = Array.from({ length: 24 }, (_, i) => i).filter(parries);
    expect(window.length).toBeGreaterThanOrEqual(8);
    expect(window.length).toBeLessThanOrEqual(20);
    expect(window.at(-1)! - window[0]! + 1).toBe(window.length);
  });

  it('leaves projectiles of allies and its own caster alone', () => {
    const sim = setup([1200, 1500], [], [1, 1, 2]);
    run(sim, 1, Button.Cast2);
    run(sim, DEF.castTicks);
    for (const owner of [0, 1]) incoming(sim, 40, { owner, vx: 0 });
    run(sim, 12);
    expect(sim.state.projectiles.map((q) => q.owner)).toEqual([0, 1]);
  });

  it('two of them destroy each other', () => {
    const sim = setup([520]);
    sim.setInput(1, { ...NEUTRAL_INPUT, buttons: Button.Cast2, aim: AIM_STEPS / 2 });
    const events = run(sim, 1, Button.Cast2);
    sim.setInput(1, NEUTRAL_INPUT);
    events.push(...run(sim, 20));
    expect(events.filter((e) => e.type === 'cast')).toHaveLength(2);
    expect(hits(events)).toEqual([]);
  });
});
