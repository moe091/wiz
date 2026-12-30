import { ACTIONS, ACTION_BUTTON, type KeyBindings, type MouseBindings } from './bindings.js';

/** How to show what to press for something: a mouse button, or the name on a key. */
export type KeyHint = { readonly mouse: MouseButton } | { readonly key: string };

/** By PointerEvent.button. */
const MOUSE_BUTTONS = ['left', 'middle', 'right', 'back', 'forward'] as const;
export type MouseButton = (typeof MOUSE_BUTTONS)[number];
/** Not every mouse has these. */
const ON_THE_SIDE: readonly MouseButton[] = ['back', 'forward'];

const NAMES: Readonly<Record<string, string>> = {
  Period: '.', Comma: ',', Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', ControlLeft: 'Ctrl', ControlRight: 'Ctrl',
};

/** What is written on the key with this KeyboardEvent.code, on an English keyboard. */
export function keyName(code: string): string {
  return NAMES[code] ?? code.replace(/^(Key|Digit|Arrow)|^(Shift|Alt|Meta)(Left|Right)$/, '$2').replace(/^Numpad(?=.)/, 'Num ');
}

/**
 * What to press for each sim button, by the first binding of each device. A
 * main mouse button says it all; one on the side comes after the key.
 */
export function keyHints(keys: KeyBindings, mouse: MouseBindings = {}): ReadonlyMap<number, readonly KeyHint[]> {
  const hints = new Map<number, readonly KeyHint[]>();
  for (const action of ACTIONS) {
    const button = MOUSE_BUTTONS[mouse[action]?.[0] ?? -1], code = keys[action][0];
    const list: KeyHint[] = [];
    if (code && (!button || ON_THE_SIDE.includes(button))) list.push({ key: keyName(code) });
    if (button) list.push({ mouse: button });
    if (list.length > 0) hints.set(ACTION_BUTTON[action], list);
  }
  return hints;
}
