import { describe, expect, it } from 'vitest';
import {
  AIM_STEPS, BUTTON_MASK, INPUT_BYTES, MAX_POINT, NEUTRAL_INPUT, Simulation, copyState, decodeInput, encodeInput, sanitizeInput,
} from '../src/index.js';
import { arenaMap, randomInputs } from './fixtures.js';

describe('input frames', () => {
  it('round-trips through the wire format', () => {
    const buf = new Uint8Array(INPUT_BYTES * 3);
    const frames = [NEUTRAL_INPUT, { buttons: BUTTON_MASK, aim: AIM_STEPS - 1, viewDelay: 0, pointX: 0, pointY: 0 }, { buttons: 0b1010101, aim: 1234, viewDelay: 0, pointX: -300, pointY: 4000 }];
    frames.forEach((f, i) => encodeInput(f, buf, i * INPUT_BYTES));
    expect(frames.map((_, i) => decodeInput(buf, i * INPUT_BYTES))).toEqual(frames);
  });

  it('sanitizes out-of-range values from untrusted sources', () => {
    expect(sanitizeInput({ buttons: 0xffff, aim: AIM_STEPS + 5, viewDelay: 0, pointX: 1e9, pointY: NaN })).toEqual({ buttons: BUTTON_MASK, aim: 5, viewDelay: 0, pointX: MAX_POINT, pointY: 0 });
    expect(decodeInput(new Uint8Array([0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0, 0]))).toEqual({ buttons: BUTTON_MASK, aim: AIM_STEPS - 1, viewDelay: 0, pointX: 0, pointY: 0 });
    expect(() => decodeInput(new Uint8Array(4))).toThrow(RangeError);
  });

  it('stores aim in state', () => {
    const sim = new Simulation(arenaMap());
    sim.addPlayer(0);
    sim.setInput(0, { buttons: 0, aim: 900, viewDelay: 0, pointX: 0, pointY: 0 });
    sim.step();
    expect(sim.getPlayer(0)!.aim).toBe(900);
  });
});

describe('copyState', () => {
  it('copies exactly and reuses the destination', () => {
    const sim = new Simulation(arenaMap());
    for (let id = 0; id < 4; id++) sim.addPlayer(id);
    const inputs = randomInputs(3, 4, 100);
    const dst = copyState(sim.state);
    const firstPlayer = dst.players[0];
    for (const frame of inputs) {
      frame.forEach((f, id) => sim.setInput(id, f));
      sim.step();
      copyState(sim.state, dst);
      expect(dst).toEqual(sim.state);
      expect(dst.players[0]).not.toBe(sim.state.players[0]);
    }
    expect(dst.players[0]).toBe(firstPlayer);
    sim.removePlayer(3);
    expect(copyState(sim.state, dst).players).toHaveLength(3);
  });

  it('tags events with the tick they produced', () => {
    const sim = new Simulation(arenaMap());
    sim.addPlayer(0);
    for (let i = 0; i < 120; i++) {
      for (const e of sim.step()) expect(e.tick).toBe(sim.tick);
    }
  });
});

describe('config serialization', () => {
  it('round-trips and hashes stably', async () => {
    const { makeConfig, writeConfig, readConfig, hashConfig, pxPerSec } = await import('../src/index.js');
    const cfg = makeConfig({ player: { maxRunSpeed: pxPerSec(420) } });
    const back = readConfig(writeConfig(cfg));
    expect(back).toEqual(cfg);
    expect(hashConfig(back)).toBe(hashConfig(cfg));
    expect(hashConfig(makeConfig())).not.toBe(hashConfig(cfg));
    const bad = writeConfig(cfg);
    bad[0] = 99;
    expect(() => readConfig(bad)).toThrow(RangeError);
  });
});
