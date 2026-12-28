import { Button } from '@wiz/sim';

/**
 * Game actions, independent of device. Each maps to one sim button. castN
 * casts whatever spell the player has equipped in slot N, not a fixed spell.
 */
export const ACTIONS = ['left', 'right', 'up', 'down', 'jump', 'levitate', 'dash', 'cast1', 'cast2', 'cast3', 'cast4', 'cast5'] as const;
export type Action = (typeof ACTIONS)[number];

export const ACTION_BUTTON: Readonly<Record<Action, number>> = {
  left: Button.Left,
  right: Button.Right,
  up: Button.Up,
  down: Button.Down,
  jump: Button.Jump,
  levitate: Button.Levitate,
  dash: Button.Dash,
  cast1: Button.Cast1,
  cast2: Button.Cast2,
  cast3: Button.Cast3,
  cast4: Button.Cast4,
  cast5: Button.Cast5,
};

/** Action -> KeyboardEvent.code values. Plain data, so it can be edited, saved and loaded. */
export type KeyBindings = Readonly<Record<Action, readonly string[]>>;

/** One player with the whole keyboard. */
export const KEYS_SOLO: KeyBindings = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  jump: ['Space'],
  levitate: ['KeyE', 'KeyL'],
  dash: ['ShiftLeft', 'ShiftRight', 'KeyJ'],
  cast1: ['KeyF'],
  cast2: [],
  cast3: ['Digit1'],
  cast4: ['Digit2'],
  cast5: ['Digit3'],
};

/** Two players sharing a keyboard: left hand... */
export const KEYS_SHARED_LEFT: KeyBindings = {
  left: ['KeyA'],
  right: ['KeyD'],
  up: ['KeyW'],
  down: ['KeyS'],
  jump: ['Space'],
  levitate: ['KeyE'],
  dash: ['ShiftLeft'],
  cast1: ['KeyF'],
  cast2: [],
  cast3: [],
  cast4: [],
  cast5: [],
};

/** ...and right hand. */
export const KEYS_SHARED_RIGHT: KeyBindings = {
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  jump: ['Enter', 'Numpad0'],
  levitate: ['Slash', 'Numpad2'],
  dash: ['ShiftRight', 'Numpad1'],
  cast1: ['Period', 'Numpad3'],
  cast2: [],
  cast3: [],
  cast4: [],
  cast5: [],
};

export function boundCodes(b: KeyBindings): string[] {
  return ACTIONS.flatMap((a) => b[a]);
}

/** Mouse buttons (PointerEvent.button) -> actions, for the player using the mouse. */
export type MouseBindings = Readonly<Partial<Record<Action, readonly number[]>>>;

export const MOUSE_SOLO: MouseBindings = {
  cast1: [0],
  cast2: [2],
};

/** Casts that go where the mouse points even though a key is pressed for them. Other cast keys aim with the direction keys. */
export const MOUSE_AIMED: readonly Action[] = ['cast3', 'cast4', 'cast5'];
