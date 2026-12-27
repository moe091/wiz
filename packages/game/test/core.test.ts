import { describe, expect, it } from 'vitest';
import { Button, NEUTRAL_INPUT, SUBPX, px, rect, type InputFrame, type MapDef, type SimEvent } from '@wiz/sim';
import { level1 } from '@wiz/maps';
import { EventQueue, FixedStepper, GameLoop, LocalSession } from '../src/core/index.js';

const TICK = 1000 / 60;
const ev = (tick: number, type: SimEvent['type'], player: number): SimEvent => ({ tick, type, player, other: -1, value: 0, x: 0, y: 0 });

describe('FixedStepper', () => {
  it('runs whole ticks and keeps the remainder as alpha', () => {
    const s = new FixedStepper();
    expect(s.advance(TICK * 2.5)).toBe(2);
    expect(s.alpha).toBeCloseTo(0.5);
    expect(s.advance(TICK * 0.5)).toBe(1);
    expect(s.alpha).toBeCloseTo(0);
  });

  it('caps steps per frame and drops the backlog', () => {
    const s = new FixedStepper({ tickMs: TICK, maxStepsPerFrame: 5, maxFrameMs: 1000 });
    expect(s.advance(1000)).toBe(5);
    expect(s.advance(0)).toBe(0);
  });

  it('pauses, single-steps and scales time', () => {
    const s = new FixedStepper();
    s.paused = true;
    expect(s.advance(1000)).toBe(0);
    expect(s.alpha).toBe(1);
    s.requestStep();
    expect(s.advance(0)).toBe(1);
    s.paused = false;
    s.timeScale = 0.5;
    expect(s.advance(TICK * 4)).toBe(2);
  });
});

describe('EventQueue', () => {
  it('delivers each (tick, type, player) once, even when re-simulated', () => {
    const q = new EventQueue();
    const e: SimEvent[] = [ev(5, 'jump', 0), ev(5, 'jump', 1)];
    q.push(e);
    q.push(e); // rollback re-emits
    expect(q.drain()).toHaveLength(2);
    q.push([ev(6, 'jump', 0)]);
    expect(q.drain()).toHaveLength(1);
  });

  it('forgets old ticks', () => {
    const q = new EventQueue(10);
    q.push([ev(1, 'land', 0)]);
    q.drain();
    q.prune(100);
    q.push([ev(1, 'land', 0)]);
    expect(q.drain()).toHaveLength(1);
  });
});

const fixedInputs = (frames: InputFrame[]) => ({ sample: () => frames });

describe('LocalSession', () => {
  it('maps local slots to player ids and keeps the previous tick', () => {
    const s = new LocalSession({ map: level1.def, localPlayers: 2 });
    expect(s.localPlayerIds).toEqual([0, 1]);
    s.tick([{ buttons: Button.Right, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 }, NEUTRAL_INPUT]);
    for (let i = 0; i < 30; i++) s.tick([{ buttons: Button.Right, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 }, NEUTRAL_INPUT]);
    const [p0, p1] = s.current.players;
    expect(p0!.vx).toBeGreaterThan(0);
    expect(p1!.vx).toBe(0);
    expect(s.previous.tick).toBe(s.current.tick - 1);
  });

  it('is deterministic: two sessions with the same inputs hash the same', () => {
    const run = (): number => {
      const s = new LocalSession({ map: level1.def, localPlayers: 2, seed: 7 });
      for (let t = 0; t < 600; t++) {
        const b = (t >> 4) & 0x7f;
        s.tick([{ buttons: b, aim: t & 4095, viewDelay: 0, pointX: 0, pointY: 0 }, { buttons: b ^ 0x3, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 }]);
      }
      return s.hash();
    };
    expect(run()).toBe(run());
  });

  it('reconfigures without losing state, and rejects bad config untouched', () => {
    const s = new LocalSession({ map: level1.def, localPlayers: 1 });
    for (let i = 0; i < 20; i++) s.tick([{ buttons: Button.Right, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 }]);
    const before = s.hash();
    s.reconfigure({ player: { maxRunSpeed: px(1) } });
    expect(s.hash()).toBe(before);
    expect(() => s.reconfigure({ player: { maxRunSpeed: 1.5 } })).toThrow();
    expect(s.playerConfig.maxRunSpeed).toBe(px(1));
    s.reset();
    expect(s.current.tick).toBe(0);
  });
});

describe('GameLoop', () => {
  it('samples input once per tick and interpolates positions', () => {
    let samples = 0;
    const session = new LocalSession({ map: level1.def, localPlayers: 1 });
    const loop = new GameLoop(session, { sample: () => (samples++, [{ buttons: Button.Right, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 }]) });
    for (let i = 0; i < 20; i++) loop.frame(TICK);
    expect(samples).toBe(session.current.tick);
    const { view } = loop.frame(TICK * 0.5);
    const p = session.current.players[0]!, q = session.previous.players[0]!;
    const pose = view.players.get(0)!;
    expect(pose.x).toBeGreaterThan(q.x / SUBPX);
    expect(pose.x).toBeLessThan(p.x / SUBPX);
  });

  it('snaps instead of interpolating across a teleport', () => {
    // A crusher that flattens the player on spawn.
    const map: MapDef = {
      solids: [
        rect(0, px(100), px(400), px(20)),
        rect(0, px(-200), px(400), px(100), { path: { points: [[0, 0], [0, px(260)]], segmentTicks: [20, 20] } }),
      ],
      spawns: [{ x: px(200), y: px(64) }],
    };
    const session = new LocalSession({ map, localPlayers: 1 });
    const loop = new GameLoop(session, fixedInputs([NEUTRAL_INPUT]));
    const events: string[] = [];
    for (let i = 0; i < 40; i++) {
      const r = loop.frame(TICK * 1.0001);
      events.push(...r.events.map((e) => e.type));
      const p = session.current.players[0]!, q = session.previous.players[0]!;
      if (Math.abs(p.y - q.y) > px(100)) expect(r.view.players.get(0)!.y).toBe(p.y / SUBPX);
    }
    expect(events).toContain('crushed');
  });
});
