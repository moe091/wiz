import { SpellId } from '@wiz/sim';

/** How a sound is played. The recordings themselves: sounds/ (bank.ts). */
export interface SoundDef {
  /** How loud, 0 to 1. The files are all about equally loud. */
  readonly gain: number;
  /** Played up to this much higher or lower each time, as a fraction, so that repeats don't grate. */
  readonly pitch?: number;
  /** At most so many at once; then the oldest makes way. */
  readonly most?: number;
  /** Not again within so long (ms). */
  readonly gap?: number;
}

const def = <K extends string>(sounds: Readonly<Record<K, SoundDef>>): Readonly<Record<K, SoundDef>> => sounds;

/** Every sound there is, by the name of its file. */
export const SOUNDS = def({
  'jump': { gain: 0.16, pitch: 0.08, most: 4 },
  'land': { gain: 0.26, pitch: 0.1, most: 4 },
  'dash': { gain: 0.38, pitch: 0.06, most: 4 },
  'levitate': { gain: 0.09 },
  'respawn': { gain: 0.35 },
  'fireball-cast': { gain: 0.42, pitch: 0.08, most: 5 },
  'fireball-explode': { gain: 0.68, pitch: 0.1, most: 6, gap: 25 },
  'icicle-cast': { gain: 0.24, pitch: 0.12, most: 6, gap: 25 },
  'icicle-shatter': { gain: 0.32, pitch: 0.14, most: 6, gap: 30 },
  'freeze': { gain: 0.35, pitch: 0.05, most: 3 },
  'slam-fall': { gain: 0.4, pitch: 0.05, most: 3 },
  'slam-land': { gain: 0.8, pitch: 0.06, most: 3 },
  'slash': { gain: 0.5, pitch: 0.06, most: 4 },
  'parry': { gain: 0.7, pitch: 0.03, most: 3 },
  'stagger': { gain: 0.42, pitch: 0.05, most: 3 },
  'torrent': { gain: 0.3 },
  'torrent-charge': { gain: 0.4, most: 3 },
  'torrent-blast': { gain: 0.7, pitch: 0.05, most: 3 },
  'hit-dealt': { gain: 0.42, pitch: 0.05, most: 4, gap: 45 },
  'hit-taken': { gain: 0.5, pitch: 0.08, most: 3, gap: 70 },
  'blocked': { gain: 0.35, pitch: 0.04, most: 2, gap: 120 },
  'death': { gain: 0.55, pitch: 0.06, most: 3 },
  'kill': { gain: 0.5, most: 2 },
  'shrine-open': { gain: 0.42, most: 1 },
  'shrine-claim': { gain: 0.5, most: 1 },
  'shrine-lost': { gain: 0.45, most: 1 },
  'round-start': { gain: 0.45, most: 1 },
  'round-won': { gain: 0.5, most: 1 },
  'round-over': { gain: 0.45, most: 1 },
  'click': { gain: 0.2, pitch: 0.04, most: 3 },
});
export type SoundId = keyof typeof SOUNDS;

export const isSound = (id: string): id is SoundId => id in SOUNDS;

/** What a spell sounds like. Whatever it leaves out makes no sound. */
export interface SpellSounds {
  /** When its wind-up begins or, without one, when its projectiles appear: once for those that appear together. */
  readonly cast?: SoundId;
  /** Its projectiles going off. */
  readonly explode?: SoundId;
  /** A channeled one, for as long as it is kept up; then as it gathers for its blast, and that. */
  readonly loop?: SoundId;
  readonly charge?: SoundId;
  readonly blast?: SoundId;
  /** A slam: on the way down, and landing. */
  readonly fall?: SoundId;
  readonly land?: SoundId;
}

const TORRENT: SpellSounds = { loop: 'torrent', charge: 'torrent-charge', blast: 'torrent-blast' };

const SPELLS: Readonly<Record<SpellId, SpellSounds>> = {
  [SpellId.Fireball]: { cast: 'fireball-cast', explode: 'fireball-explode' },
  [SpellId.Icicles]: { cast: 'icicle-cast', explode: 'icicle-shatter' },
  [SpellId.Slam]: { fall: 'slam-fall', land: 'slam-land' },
  [SpellId.ArcaneTorrent]: TORRENT,
  [SpellId.ArcaneLaser]: TORRENT,
  [SpellId.Slash]: { cast: 'slash' },
};

/** The sounds of a spell by id, as found in projectiles and events. */
export const spellSounds = (id: number): SpellSounds => (SPELLS as Readonly<Record<number, SpellSounds>>)[id] ?? {};
