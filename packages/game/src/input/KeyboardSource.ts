import { AIM_STEPS, type InputFrame } from '@wiz/sim';
import { ACTIONS, ACTION_BUTTON, type KeyBindings } from './bindings.js';
import type { KeyboardDevice } from './devices/KeyboardDevice.js';
import type { InputSource } from './InputSource.js';

/** Aim for each 8-way direction, indexed [dy + 1][dx + 1]. 0 = right, clockwise. */
const AIM_8: readonly (readonly number[])[] = [
  [AIM_STEPS * 5 / 8, AIM_STEPS * 6 / 8, AIM_STEPS * 7 / 8],
  [AIM_STEPS * 4 / 8, -1, 0],
  [AIM_STEPS * 3 / 8, AIM_STEPS * 2 / 8, AIM_STEPS * 1 / 8],
];

/**
 * Keyboard player. Aim follows the held direction keys (8-way) and stays
 * where it was when none are held. Mouse aim will be a separate source
 * concern (it needs the player's screen position), not a sim change.
 */
export class KeyboardSource implements InputSource {
  private aim = 0;

  constructor(private readonly device: KeyboardDevice, private readonly bindings: KeyBindings) {
    device.capture(ACTIONS.flatMap((a) => bindings[a]));
  }

  sample(): InputFrame {
    let buttons = 0;
    for (const a of ACTIONS) {
      if (this.bindings[a].some((code) => this.device.isHeld(code))) buttons |= ACTION_BUTTON[a];
    }
    const dx = (buttons & ACTION_BUTTON.right ? 1 : 0) - (buttons & ACTION_BUTTON.left ? 1 : 0);
    const dy = (buttons & ACTION_BUTTON.down ? 1 : 0) - (buttons & ACTION_BUTTON.up ? 1 : 0);
    const dir = AIM_8[dy + 1]![dx + 1]!;
    if (dir >= 0) this.aim = dir;
    return { buttons, aim: this.aim };
  }
}
