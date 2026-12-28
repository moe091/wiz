import { ACTIONS, ACTION_BUTTON, type KeyBindings, type MouseBindings } from './bindings.js';

/** How to show what to press for something: a mouse button, or the name on a key. */
export type KeyHint = { readonly mouse: 'left' | 'middle' | 'right' } | { readonly key: string };

const MOUSE_BUTTONS = ['left', 'middle', 'right'] as const;

const NAMES: Readonly<Record<string, string>> = {
  Period: '.', Comma: ',', Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', ControlLeft: 'Ctrl', ControlRight: 'Ctrl',
};

/** What is written on the key with this KeyboardEvent.code, on an English keyboard. */
export function keyName(code: string): string {
  return NAMES[code] ?? code.replace(/^(Key|Digit|Arrow)|^(Shift|Alt|Meta)(Left|Right)$/, '$2').replace(/^Numpad(?=.)/, 'Num ');
}

/** What to press for each sim button, by the first binding it has. The mouse comes first. */
export function keyHints(keys: KeyBindings, mouse: MouseBindings = {}): ReadonlyMap<number, KeyHint> {
  const hints = new Map<number, KeyHint>();
  for (const action of ACTIONS) {
    const button = MOUSE_BUTTONS[mouse[action]?.[0] ?? -1], code = keys[action][0];
    if (button) hints.set(ACTION_BUTTON[action], { mouse: button });
    else if (code) hints.set(ACTION_BUTTON[action], { key: keyName(code) });
  }
  return hints;
}
