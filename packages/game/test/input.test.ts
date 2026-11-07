import { describe, expect, it } from 'vitest';
import { AIM_STEPS, Button } from '@wiz/sim';
import {
  KEYS_SHARED_LEFT, KEYS_SHARED_RIGHT, KEYS_SOLO, KeyboardDevice, KeyboardSource, LocalInputs, boundCodes,
} from '../src/input/index.js';

const device = (): KeyboardDevice => new KeyboardDevice(null);

describe('KeyboardDevice', () => {
  it('latches a tap shorter than a tick for exactly one tick', () => {
    const kb = device();
    const inputs = new LocalInputs([new KeyboardSource(kb, KEYS_SOLO)], [kb]);
    kb.press('Space');
    kb.release('Space');
    expect(inputs.sample()[0]!.buttons).toBe(Button.Jump);
    expect(inputs.sample()[0]!.buttons).toBe(0);
  });

  it('reports held keys every tick until released', () => {
    const kb = device();
    const inputs = new LocalInputs([new KeyboardSource(kb, KEYS_SOLO)], [kb]);
    kb.press('KeyD');
    for (let i = 0; i < 3; i++) expect(inputs.sample()[0]!.buttons).toBe(Button.Right);
    kb.release('KeyD');
    expect(inputs.sample()[0]!.buttons).toBe(0);
  });

  it('releases everything when focus is lost', () => {
    const target = new EventTarget();
    const kb = new KeyboardDevice(target);
    kb.press('KeyA');
    kb.endTick();
    target.dispatchEvent(new Event('blur'));
    expect(kb.isHeld('KeyA')).toBe(false);
    kb.dispose();
  });
});

describe('KeyboardSource', () => {
  it('aims 8-way with the direction keys and keeps the last aim', () => {
    const kb = device();
    const src = new KeyboardSource(kb, KEYS_SOLO);
    const aimWith = (...codes: string[]): number => {
      codes.forEach((c) => kb.press(c));
      const a = src.sample().aim;
      codes.forEach((c) => kb.release(c));
      kb.endTick();
      return a;
    };
    expect(aimWith()).toBe(0);
    expect(aimWith('KeyS')).toBe(AIM_STEPS / 4);
    expect(aimWith()).toBe(AIM_STEPS / 4);
    expect(aimWith('KeyW', 'KeyA')).toBe((AIM_STEPS * 5) / 8);
    expect(aimWith('KeyA')).toBe(AIM_STEPS / 2);
  });
});

describe('local multiplayer on one keyboard', () => {
  it('routes each binding set to its own slot', () => {
    const kb = device();
    const inputs = new LocalInputs([new KeyboardSource(kb, KEYS_SHARED_LEFT), new KeyboardSource(kb, KEYS_SHARED_RIGHT)], [kb]);
    kb.press('KeyD');
    kb.press('Enter');
    const [a, b] = inputs.sample();
    expect(a!.buttons).toBe(Button.Right);
    expect(b!.buttons).toBe(Button.Jump);
  });

  it('shared bindings never overlap', () => {
    const left = new Set(boundCodes(KEYS_SHARED_LEFT));
    expect(boundCodes(KEYS_SHARED_RIGHT).filter((c) => left.has(c))).toEqual([]);
  });
});
