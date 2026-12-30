import { el } from './dom.js';

/** How loud the game is, 0 to 1. audio/Volume is one. */
export interface VolumeSetting {
  readonly value: number;
  set(value: number): void;
  /** Returns a function that ends it. */
  onChange(f: (value: number) => void): () => void;
}

const STEP = 0.1, NOTE_MS = 1200;
const KEYS: Readonly<Record<string, number>> = { Minus: -STEP, NumpadSubtract: -STEP, Equal: STEP, NumpadAdd: STEP };

const percent = (value: number): string => `${Math.round(value * 100)}%`;

export function volumeSlider(volume: VolumeSetting): { readonly element: HTMLElement; dispose(): void } {
  const input = el('input'), shown = el('span');
  input.type = 'range';
  input.min = '0';
  input.max = '1';
  input.step = '0.05';
  const show = (value: number): void => {
    input.value = String(value);
    shown.textContent = percent(value);
  };
  show(volume.value);
  input.addEventListener('input', () => volume.set(Number(input.value)));
  return { element: el('label', 'volume', 'Volume', input, shown), dispose: volume.onChange(show) };
}

/** Changes the volume with - and +, anywhere, and says so in a corner. Lasts as long as the page. */
export class VolumeKeys {
  private readonly note = el('div', 'volume-note');
  private timer = 0;

  constructor(parent: HTMLElement, volume: VolumeSetting) {
    this.note.hidden = true;
    this.note.setAttribute('role', 'status');
    parent.append(this.note);
    window.addEventListener('keydown', (e) => {
      const step = KEYS[e.code], typing = e.target instanceof HTMLInputElement && e.target.type !== 'range';
      if (step === undefined || typing || e.ctrlKey || e.metaKey || e.altKey) return; // Ctrl and these zoom the page
      volume.set(volume.value + step);
      this.note.textContent = volume.value === 0 ? 'Sound off' : `Volume ${percent(volume.value)}`;
      this.note.hidden = false;
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => (this.note.hidden = true), NOTE_MS);
    });
  }
}
