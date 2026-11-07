import type { InputFrame } from '@wiz/sim';

/**
 * Produces the input for one local player each tick. Keyboard now; gamepad,
 * touch or an AI bot later. A source only reads devices: it never looks at
 * game state, so what it returns means the same thing on every machine.
 */
export interface InputSource {
  sample(): InputFrame;
}

/**
 * Physical device state shared by any number of sources (two players on one
 * keyboard). endTick() runs once after every source has sampled, so latched
 * presses count for exactly one tick for all of them.
 */
export interface InputDevice {
  endTick(): void;
  dispose(): void;
}
