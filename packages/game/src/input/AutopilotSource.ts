import type { InputFrame } from '@wiz/sim';
import { BotBrain, type BotDifficulty, type BotSense } from '@wiz/server';
import type { InputSource } from './InputSource.js';

export interface AutopilotOptions {
  /** Attack the nearest opponent. Default true. */
  readonly shoot?: boolean;
  readonly difficulty?: BotDifficulty;
  /** Supplied by whoever knows the game, like mouse aim's origin; null while unknown. */
  readonly sense: () => BotSense | null;
  readonly seed?: number;
}

/**
 * The server's bot playing as a client, for testing: its inputs go through
 * the same prediction, network and server path as a human's.
 */
export class AutopilotSource implements InputSource {
  private readonly brain: BotBrain;

  constructor(private readonly opts: AutopilotOptions) {
    this.brain = new BotBrain((opts.seed ?? Date.now()) | 0, {
      shoot: opts.shoot ?? true, ...(opts.difficulty ? { difficulty: opts.difficulty } : {}),
    });
  }

  sample(): InputFrame {
    return this.brain.decide(this.opts.sense());
  }
}
