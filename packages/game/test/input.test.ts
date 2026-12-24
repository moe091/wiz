import { describe, expect, it } from 'vitest';
import { AIM_STEPS, Button } from '@wiz/sim';
import {
  AutopilotSource, KEYS_SHARED_LEFT, MOUSE_SOLO, PointerDevice, KEYS_SHARED_RIGHT, KEYS_SOLO, KeyboardDevice, KeyboardSource, LocalInputs, boundCodes,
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

describe('AutopilotSource', () => {
  it('runs both ways, jumps, dashes, levitates and fires roughly at its target', () => {
    let selfX = 0;
    const target = { x: 300, y: 0 }; // straight to the right
    const auto = new AutopilotSource({ seed: 5, sense: () => ({ self: { x: selfX, y: 0 }, target }) });
    const seen = new Set<number>();
    const castAims: number[] = [];
    for (let i = 0; i < 3600; i++) {
      const f = auto.sample();
      for (const b of [Button.Left, Button.Right, Button.Jump, Button.Dash, Button.Levitate, Button.Cast1]) {
        if (f.buttons & b) seen.add(b);
      }
      if (f.buttons & Button.Cast1) castAims.push(f.aim);
      selfX += f.buttons & Button.Right ? 2 : f.buttons & Button.Left ? -2 : 0;
      selfX = Math.max(-400, Math.min(250, selfX)); // walls, so it has to turn around
    }
    expect(seen.size).toBe(6);
    expect(castAims.length).toBeGreaterThan(30); // about one a second
    // Aimed to the right (aim 0), within ~15 degrees.
    for (const a of castAims) expect(Math.min(a, AIM_STEPS - a)).toBeLessThan(AIM_STEPS / 24);
  });

  it('never shoots with shoot: false, and copes without a view', () => {
    const auto = new AutopilotSource({ seed: 1, shoot: false });
    for (let i = 0; i < 2000; i++) expect(auto.sample().buttons & Button.Cast1).toBe(0);
  });
});

describe('KeyboardSource with a mouse', () => {
  function setup() {
    const kb = device();
    const mouse = new PointerDevice(null, null);
    const origin = { x: 100, y: 100 };
    const src = new KeyboardSource(kb, KEYS_SOLO, { device: mouse, bindings: MOUSE_SOLO, origin: () => origin });
    const inputs = new LocalInputs([src], [kb, mouse]);
    const pointAt = (x: number, y: number): void => {
      mouse.x = x;
      mouse.y = y;
      mouse.moves++;
    };
    return { kb, mouse, inputs, pointAt };
  }

  it('a click aims at the mouse even right after dashing with the direction keys', () => {
    const { kb, mouse, inputs, pointAt } = setup();
    pointAt(100, 200); // straight down
    inputs.sample();
    kb.press('KeyW');
    kb.press('KeyD');
    kb.press('ShiftLeft'); // dash up-right
    inputs.sample();
    kb.release('ShiftLeft');
    for (let i = 0; i < 10; i++) inputs.sample(); // still steering up-right, mouse untouched
    mouse.press(0);
    const f = inputs.sample()[0]!;
    expect(f.buttons & Button.Cast1).toBeTruthy();
    expect(f.aim).toBe(AIM_STEPS / 4);
  });

  it('the cast key aims with the direction keys, the mouse aim is kept for clicks', () => {
    const { kb, mouse, inputs, pointAt } = setup();
    pointAt(100, 0); // straight up
    inputs.sample();
    kb.press('KeyA');
    kb.press('KeyF');
    expect(inputs.sample()[0]!.aim).toBe(AIM_STEPS / 2); // left, from the keys
    kb.release('KeyF');
    kb.release('KeyA');
    mouse.press(0);
    expect(inputs.sample()[0]!.aim).toBe((AIM_STEPS * 3) / 4); // up, from the mouse
  });
});
