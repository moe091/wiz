import { describe, expect, it } from 'vitest';
import { AIM_STEPS, Button } from '@wiz/sim';
import {
  KEYS_SHARED_LEFT, MOUSE_SOLO, PointerDevice, KEYS_SHARED_RIGHT, KEYS_SOLO, KeyboardDevice, KeyboardSource, LocalInputs, MOUSE_AIMED, boundCodes, keyHints, keyName,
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

describe('KeyboardSource with a mouse', () => {
  function setup() {
    const kb = device();
    const mouse = new PointerDevice(null, null);
    const origin = { x: 100, y: 100 };
    const src = new KeyboardSource(kb, KEYS_SOLO, { device: mouse, bindings: MOUSE_SOLO, aimed: MOUSE_AIMED, origin: () => origin });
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

  it('the keys of the other spell slots aim with the mouse', () => {
    const { kb, inputs, pointAt } = setup();
    pointAt(100, 0); // straight up
    inputs.sample();
    kb.press('KeyA');
    kb.press('KeyE');
    expect(inputs.sample()[0]).toMatchObject({ buttons: Button.Left | Button.Cast4, aim: (AIM_STEPS * 3) / 4 });
  });

  it('the side buttons cast the first two of them, aim with the mouse and never leave the page', () => {
    const { mouse, inputs, pointAt } = setup();
    pointAt(100, 0); // straight up
    inputs.sample();
    mouse.press(3);
    mouse.press(4);
    expect(inputs.sample()[0]).toMatchObject({ buttons: Button.Cast3 | Button.Cast4, aim: (AIM_STEPS * 3) / 4 });

    const target = new EventTarget();
    new PointerDevice(new EventTarget(), target);
    const goesOn = (type: string, button: number): boolean => target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { button }));
    expect(['mousedown', 'mouseup', 'auxclick'].flatMap((type) => [goesOn(type, 3), goesOn(type, 4)])).toEqual(Array(6).fill(false));
    expect([goesOn('mousedown', 0), goesOn('mouseup', 0)]).toEqual([true, true]);
  });

  it('names what to press, from the bindings', () => {
    const solo = keyHints(KEYS_SOLO, MOUSE_SOLO), right = keyHints(KEYS_SHARED_RIGHT);
    expect([Button.Dash, Button.Cast1, Button.Cast2, Button.Cast3, Button.Cast5].map((b) => solo.get(b)))
      .toEqual([[{ key: 'Shift' }], [{ mouse: 'left' }], [{ mouse: 'right' }], [{ key: 'Q' }, { mouse: 'back' }], [{ key: 'R' }]]);
    expect([Button.Dash, Button.Cast1, Button.Cast2].map((b) => right.get(b))).toEqual([[{ key: 'Shift' }], [{ key: '.' }], undefined]);
    expect(['Space', 'KeyF', 'ArrowLeft', 'Numpad3', 'F5', 'ControlLeft'].map(keyName)).toEqual(['Space', 'F', 'Left', 'Num 3', 'F5', 'Ctrl']);
  });

  it('reports what the pointer is over, for drawn spells', () => {
    const kb = device(), mouse = new PointerDevice(null, null);
    const src = new KeyboardSource(kb, KEYS_SOLO, { device: mouse, bindings: MOUSE_SOLO, origin: () => null, toWorld: (x, y) => ({ x: x * 2 + 0.4, y: y - 500 }) });
    expect(src.sample()).toMatchObject({ pointX: 0, pointY: 0 }); // hasn't moved yet
    Object.assign(mouse, { x: 100, y: 40, moves: 1 });
    mouse.press(2);
    expect(src.sample()).toMatchObject({ buttons: Button.Cast2, pointX: 200, pointY: -460 });
  });

  it('notices a second mouse button while the first is held', () => {
    const surface = new EventTarget(), target = new EventTarget(), mouse = new PointerDevice(surface, target);
    const fire = (t: EventTarget, type: string, button: number): boolean => t.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { button }));
    fire(surface, 'mousedown', 2);
    fire(surface, 'mousedown', 0);
    fire(target, 'mouseup', 0);
    mouse.endTick();
    expect([mouse.isHeld(2), mouse.isHeld(0)]).toEqual([true, false]);
    expect(fire(target, 'contextmenu', 2)).toBe(false); // released over some panel: still no menu
  });
});
