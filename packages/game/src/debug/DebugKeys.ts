import { CLEAN_VIEW_KEY, isCleanView } from './cleanView.js';

/**
 * One-shot debug hotkeys (KeyboardEvent.code -> action). Separate from game
 * input on purpose: these act on the client, never on the sim's inputs.
 */
export class DebugKeys {
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLInputElement && t.type !== 'range' && t.type !== 'checkbox') return;
    if (isCleanView() && e.code !== CLEAN_VIEW_KEY) return;
    const fn = this.actions[e.code];
    if (!fn) return;
    e.preventDefault();
    fn();
  };

  constructor(private readonly actions: Readonly<Record<string, () => void>>, private readonly target: Window = window) {
    target.addEventListener('keydown', this.onKey);
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onKey);
  }
}
