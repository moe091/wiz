import { AIM_STEPS, SPELL_SLOTS, type InputFrame } from '@wiz/sim';
import { ACTIONS, ACTION_BUTTON, type Action, type KeyBindings, type MouseBindings } from './bindings.js';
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

/** The world position (px) under a point on screen (client pixels); null if unknown. */
export type ToWorld = (x: number, y: number) => { x: number; y: number } | null;

export interface MouseOptions {
  readonly device: PointerDevice;
  readonly bindings: MouseBindings;
  /** Casts that aim at the pointer even with a key. */
  readonly aimed?: readonly Action[];
  readonly origin: AimOrigin;
  /** What the pointer is over, for drawn spells. */
  readonly toWorld?: ToWorld;
}

/**
 * Keyboard player, optionally with a mouse. Aim depends on how you cast:
 * a mouse button aims at the pointer, and so do the cast keys in `aimed`; any
 * other cast key aims with the direction keys (8-way, keeping the last direction). Moving and dashing never change
 * where the mouse aims. Mouse aim needs the player's on-screen position,
 * which the render layer supplies through `origin`, so this stays engine-free.
 */
export class KeyboardSource implements InputSource {
  private keyAim = 0;
  private mouseAim = 0;
  /** True once the pointer has moved: until then the mouse has no aim to offer. */
  private mouseUsed = false;

  constructor(
    private readonly device: KeyboardDevice,
    private readonly bindings: KeyBindings,
    private readonly mouse: MouseOptions | null = null,
  ) {
    device.capture(ACTIONS.flatMap((a) => bindings[a]));
  }

  sample(): InputFrame {
    let buttons = 0;
    let castByKey = false, castByMouse = false;
    for (const a of ACTIONS) {
      const key = this.bindings[a].some((code) => this.device.isHeld(code));
      const click = this.mouse?.bindings[a]?.some((b) => this.mouse!.device.isHeld(b)) ?? false;
      if (key || click) buttons |= ACTION_BUTTON[a];
      if (SPELL_SLOTS.some((s) => s.button === ACTION_BUTTON[a])) {
        const atPointer = this.mouse?.aimed?.includes(a) ?? false;
        castByKey ||= key && !atPointer;
        castByMouse ||= click || (key && atPointer);
      }
    }
    const dx = (buttons & ACTION_BUTTON.right ? 1 : 0) - (buttons & ACTION_BUTTON.left ? 1 : 0);
    const dy = (buttons & ACTION_BUTTON.down ? 1 : 0) - (buttons & ACTION_BUTTON.up ? 1 : 0);
    const dir = AIM_8[dy + 1]![dx + 1]!;

    if (dir >= 0) this.keyAim = dir;

    const m = this.mouse;
    let pointX = 0, pointY = 0;
    if (m) {
      if (m.device.moves > 0) this.mouseUsed = true;
      // Recomputed every tick: the player moves even when the pointer doesn't.
      const o = m.origin();
      if (this.mouseUsed && o && (m.device.x !== o.x || m.device.y !== o.y)) {
        const turns = Math.atan2(m.device.y - o.y, m.device.x - o.x) / (Math.PI * 2);
        this.mouseAim = ((Math.round(turns * AIM_STEPS) % AIM_STEPS) + AIM_STEPS) % AIM_STEPS;
      }
    }
    const point = m && this.mouseUsed ? m.toWorld?.(m.device.x, m.device.y) : null;
    if (point) {
      pointX = Math.round(point.x);
      pointY = Math.round(point.y);
    }
    // Without a cast it aims with the mouse too, once that has been used.
    const useMouse = this.mouseUsed && !(castByKey && !castByMouse);
    return { buttons, aim: useMouse ? this.mouseAim : this.keyAim, viewDelay: 0, pointX, pointY };
  }
}
