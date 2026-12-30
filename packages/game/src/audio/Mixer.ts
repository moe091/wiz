import type { Heard } from './hearing.js';
import type { HeldSound, SoundOut } from './SoundOut.js';
import { SOUNDS, type SoundId } from './sounds.js';
import type { Volume } from './Volume.js';

/** Seconds. */
const FADE = { cut: 0.05, held: 0.25, follow: 0.05 };
/** Too quiet to bother. */
const SILENT = 0.01;

interface Voice {
  readonly id: SoundId;
  readonly key: string | undefined;
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  readonly pan: StereoPannerNode;
}

/**
 * Plays sounds with the Web Audio API. Browsers allow that only once the
 * player has clicked or pressed a key; whatever comes before is dropped, not
 * saved up. Silent while the page is hidden.
 */
export class Mixer implements SoundOut {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly buffers = new Map<SoundId, AudioBuffer[]>();
  /** One-shots still sounding, oldest first. */
  private voices: Voice[] = [];
  private readonly held = new Map<string, Voice>();
  private readonly lastStart = new Map<SoundId, number>();
  /** Fetched at once, decoded when there is something to decode them with. */
  private readonly loading: readonly (readonly [SoundId, Promise<ArrayBuffer | null>])[];

  constructor(files: ReadonlyMap<SoundId, readonly string[]>, private readonly volume: Volume) {
    this.loading = [...files].flatMap(([id, urls]) => urls.map((url) => [id, load(url)] as const));
    volume.onChange(() => this.applyVolume());
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, this.wake, true);
    document.addEventListener('visibilitychange', this.wake);
  }

  play(id: SoundId, heard: Heard, key?: string): void {
    const { context } = this, { gap = 0, most = 4 } = SOUNDS[id];
    if (context?.state !== 'running' || heard.gain * SOUNDS[id].gain < SILENT) return;
    const last = this.lastStart.get(id);
    if (last !== undefined && (context.currentTime - last) * 1000 < gap) return;
    const voice = this.start(id, heard, key, false);
    if (!voice) return;
    this.lastStart.set(id, context.currentTime);
    const same = this.voices.filter((v) => v.id === id);
    if (same.length >= most) this.end(same[0]!, FADE.cut);
    this.voices.push(voice);
    voice.source.onended = () => (this.voices = this.voices.filter((v) => v !== voice));
  }

  cut(key: string): void {
    for (const v of this.voices.filter((x) => x.key === key)) this.end(v, FADE.cut);
  }

  hold(sounds: ReadonlyMap<string, HeldSound>): void {
    const { context } = this;
    if (context?.state !== 'running') return;
    for (const [key, v] of this.held) {
      if (sounds.get(key)?.id === v.id) continue;
      this.end(v, FADE.held);
      this.held.delete(key);
    }
    for (const [key, s] of sounds) {
      let v = this.held.get(key);
      if (!v) {
        v = this.start(s.id, { gain: 0, pan: s.pan }, key, true) ?? undefined;
        if (!v) continue; // not loaded yet
        this.held.set(key, v);
      }
      v.gain.gain.setTargetAtTime(s.gain * SOUNDS[s.id].gain, context.currentTime, FADE.follow);
      v.pan.pan.setTargetAtTime(s.pan, context.currentTime, FADE.follow);
    }
  }

  /** Bound: a listener. Browsers may also put sound to sleep by themselves, so every key and click tries. */
  private readonly wake = (e: Event): void => {
    if (document.hidden) return void this.context?.suspend();
    if (!this.context && e.type !== 'visibilitychange') this.open();
    if (this.context?.state === 'suspended') this.context.resume().catch(() => {}); // not yet: the next one will do
  };

  private open(): void {
    const context = new AudioContext({ latencyHint: 'interactive' }), master = context.createGain(), limiter = context.createDynamicsCompressor();
    // Leaves single sounds alone and keeps many at once from distorting.
    limiter.threshold.value = -9;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    master.connect(limiter).connect(context.destination);
    this.context = context;
    this.master = master;
    this.applyVolume();
    for (const [id, data] of this.loading) {
      void data.then((d) => d && context.decodeAudioData(d)).then((buffer) => {
        if (buffer) this.buffers.set(id, [...(this.buffers.get(id) ?? []), buffer]);
      }).catch((e: unknown) => console.warn(`[sound] ${id} can't be played:`, e));
    }
  }

  private applyVolume(): void {
    // Squared: half way on the slider then sounds about half as loud.
    this.master?.gain.setTargetAtTime(this.volume.value ** 2, this.context!.currentTime, 0.02);
  }

  private start(id: SoundId, heard: Heard, key: string | undefined, loop: boolean): Voice | null {
    const context = this.context!, takes = this.buffers.get(id), def = SOUNDS[id];
    if (!takes) return null;
    const source = context.createBufferSource(), gain = context.createGain(), pan = context.createStereoPanner();
    source.buffer = takes[Math.floor(Math.random() * takes.length)]!;
    source.loop = loop;
    source.playbackRate.value = 1 + (def.pitch ?? 0) * (Math.random() * 2 - 1);
    gain.gain.value = heard.gain * def.gain;
    pan.pan.value = heard.pan;
    source.connect(gain).connect(pan).connect(this.master!);
    source.start(0, loop ? Math.random() * source.buffer.duration : 0); // or several at once would beat in step
    return { id, key, source, gain, pan };
  }

  private end(v: Voice, fade: number): void {
    const now = this.context!.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setTargetAtTime(0, now, fade / 3);
    v.source.stop(now + fade * 1.5);
    this.voices = this.voices.filter((x) => x !== v);
  }
}

async function load(url: string): Promise<ArrayBuffer | null> {
  try {
    const reply = await fetch(url);
    if (!reply.ok) throw new Error(`${reply.status}`);
    return await reply.arrayBuffer();
  } catch (e) {
    console.warn(`[sound] ${url} not loaded:`, e);
    return null;
  }
}
