import { AIM_STEPS, Button, type InputFrame } from '@wiz/sim';
import type { Bot } from './Lobby.js';

/**
 * Wanders left and right, jumps and dashes now and then. Deterministic for a
 * given seed. Only for exercising netcode (remote interpolation) until real
 * players or AI exist.
 */
export function wanderBot(seed: number): Bot {
  let s = seed | 0;
  const rnd = (n: number): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  let dir = Button.Right;
  let frame: InputFrame = { buttons: 0, aim: 0, viewDelay: 0 };
  return (tick) => {
    if (tick % 15 !== 0) return frame;
    if (rnd(6) === 0) dir = dir === Button.Right ? Button.Left : Button.Right;
    let buttons = dir;
    if (rnd(3) === 0) buttons |= Button.Jump;
    if (rnd(12) === 0) buttons |= Button.Dash;
    frame = { buttons, aim: dir === Button.Right ? 0 : AIM_STEPS / 2, viewDelay: 0 };
    return frame;
  };
}
