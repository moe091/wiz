import { Button } from '@wiz/sim';

/**
 * Game actions, independent of device. Each maps to one sim button. castN
 * casts whatever spell the player has equipped in slot N, not a fixed spell.
 */
export const ACTIONS = ['left', 'right', 'up', 'down', 'jump', 'levitate', 'dash', 'cast1', 'cast2'] as const;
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
};

export function boundCodes(b: KeyBindings): string[] {
  return ACTIONS.flatMap((a) => b[a]);
}

/** Mouse buttons (PointerEvent.button) -> actions, for the player using the mouse. */
export const MOUSE_SOLO: Readonly<Partial<Record<Action, readonly number[]>>> = {
  cast1: [0],
  cast2: [2],
};
