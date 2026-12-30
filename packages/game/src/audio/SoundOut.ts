import type { Heard } from './hearing.js';
import type { SoundId } from './sounds.js';

/** A sound that goes on for as long as something does. */
export interface HeldSound extends Heard {
  readonly id: SoundId;
}

/** Something that plays sounds. Mixer is the real one. */
export interface SoundOut {
  /** @param key to cut it short by, if that may be needed */
  play(id: SoundId, heard: Heard, key?: string): void;
  /** Fades out what was played with this key, if it is still going. */
  cut(key: string): void;
  /** What should be sounding right now, by any stable key: starts what is new, ends what is no longer in it. */
  hold(sounds: ReadonlyMap<string, HeldSound>): void;
}
