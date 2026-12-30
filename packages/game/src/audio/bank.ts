import { isSound, type SoundId } from './sounds.js';

/**
 * Which files there are for each sound. A file is called after its sound,
 * with a number behind it if there are several to pick from at random:
 * parry.wav, or parry-1.mp3 and parry-2.mp3. Recorded ones replace the
 * generated ones altogether. See sounds/README.md.
 * @param files path -> address
 */
export function soundFiles(files: Readonly<Record<string, string>>): { readonly files: ReadonlyMap<SoundId, readonly string[]>; readonly unknown: readonly string[] } {
  const generated = new Map<SoundId, string[]>(), recorded = new Map<SoundId, string[]>(), unknown: string[] = [];
  for (const path of Object.keys(files).sort()) {
    const id = path.slice(path.lastIndexOf('/') + 1).replace(/\.\w+$/, '').replace(/-\d+$/, '');
    if (!isSound(id)) {
      unknown.push(path);
      continue;
    }
    const into = path.includes('/recorded/') ? recorded : generated;
    into.set(id, [...(into.get(id) ?? []), files[path]!]);
  }
  return { files: new Map([...generated, ...recorded]), unknown };
}

/** Every file in sounds/, as the build found them. */
export const allSoundFiles = (): Readonly<Record<string, string>> =>
  import.meta.glob<string>('../../sounds/{generated,recorded}/*.{wav,mp3,ogg,m4a,webm}', { eager: true, query: '?url', import: 'default' });
