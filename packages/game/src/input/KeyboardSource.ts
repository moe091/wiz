import { AIM_STEPS, type InputFrame } from '@wiz/sim';
import { ACTIONS, ACTION_BUTTON, type Action, type KeyBindings } from './bindings.js';
import type { KeyboardDevice } from './devices/KeyboardDevice.js';
import type { PointerDevice } from './devices/PointerDevice.js';
import type { InputSource } from './InputSource.js';

/** Aim for each 8-way direction, indexed [dy + 1][dx + 1]. 0 = right, clockwise. */
const AIM_8: readonly (readonly number[])[] = [
  [AIM_STEPS * 5 / 8, AIM_STEPS * 6 / 8, AIM_STEPS * 7 / 8],
  [AIM_STEPS * 4 / 8, -1, 0],
  [AIM_STEPS * 3 / 8, AIM_STEPS * 2 / 8, AIM_STEPS * 1 / 8],
];

/** Where the aim originates on screen (the player's hand), in client pixels; null if unknown. */
export type AimOrigin = () => { x: number; y: number } | null;

export interface MouseOptions {
  readonly device: PointerDevice;
  readonly bindings: Readonly<Partial<Record<Action, readonly number[]>>>;
  readonly origin: AimOrigin;
}

/**
 * Keyboard player, optionally with a mouse. Aim follows whichever was used
 * last: the mouse (angle from the player to the pointer) or the direction
 * keys (8-way). Mouse aim needs the player's on-screen position, which the
 * render layer supplies through `origin`, so this stays engine-free.
 */
export class KeyboardSource implements InputSource {
  private aim = 0;
  private lastMoves = -1;
  private mouseAiming = false;

  constructor(
    private readonly device: KeyboardDevice,
    private readonly bindings: KeyBindings,
    private readonly mouse: MouseOptions | null = null,
  ) {
    device.capture(ACTIONS.flatMap((a) => bindings[a]));
  }

  sample(): InputFrame {
    let buttons = 0;
    for (const a of ACTIONS) {
      const key = this.bindings[a].some((code) => this.device.isHeld(code));
      const click = this.mouse?.bindings[a]?.some((b) => this.mouse!.device.isHeld(b)) ?? false;
      if (key || click) buttons |= ACTION_BUTTON[a];
    }
    const dx = (buttons & ACTION_BUTTON.right ? 1 : 0) - (buttons & ACTION_BUTTON.left ? 1 : 0);
    const dy = (buttons & ACTION_BUTTON.down ? 1 : 0) - (buttons & ACTION_BUTTON.up ? 1 : 0);
    const dir = AIM_8[dy + 1]![dx + 1]!;

    const m = this.mouse;
    if (m && m.device.moves !== this.lastMoves) {
      this.lastMoves = m.device.moves;
      this.mouseAiming = true;
    } else if (dir >= 0 && (dy !== 0 || !m)) {
      // Up/down keys switch back to keyboard aim; plain left/right only does without a mouse.
      this.mouseAiming = false;
    }

    if (this.mouseAiming && m) {
      const o = m.origin();
      if (o && (m.device.x !== o.x || m.device.y !== o.y)) {
        const turns = Math.atan2(m.device.y - o.y, m.device.x - o.x) / (Math.PI * 2);
        this.aim = ((Math.round(turns * AIM_STEPS) % AIM_STEPS) + AIM_STEPS) % AIM_STEPS;
      }
    } else if (dir >= 0) {
      this.aim = dir;
    }
    return { buttons, aim: this.aim, viewDelay: 0 };
  }
}
