import type { InputFrame } from '@wiz/sim';
import type { InputProvider } from '../core/GameLoop.js';
import type { InputDevice, InputSource } from './InputSource.js';

/**
 * The players on this machine: one source per local slot, plus the devices
 * they read. Slot i drives session.localPlayerIds[i].
 */
export class LocalInputs implements InputProvider {
  constructor(
    private readonly sources: readonly InputSource[],
    private readonly devices: readonly InputDevice[],
  ) {}

  get slots(): number {
    return this.sources.length;
  }

  sample(): InputFrame[] {
    const frames = this.sources.map((s) => s.sample());
    for (const d of this.devices) d.endTick();
    return frames;
  }

  dispose(): void {
    for (const d of this.devices) d.dispose();
  }
}
