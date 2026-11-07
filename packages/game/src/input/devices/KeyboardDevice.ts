import type { InputDevice } from '../InputSource.js';

/**
 * Raw keyboard state from DOM events, keyed by KeyboardEvent.code (physical
 * key, so bindings work on any layout).
 *
 * A key pressed and released between two ticks would be invisible to a
 * "is it down right now?" check, so presses are latched: a key reads as held
 * until the tick after it was pressed, however short the tap was.
 */
export class KeyboardDevice implements InputDevice {
  private readonly down = new Set<string>();
  private readonly tapped = new Set<string>();
  private readonly captured = new Set<string>();
  private readonly listeners: [string, (e: Event) => void][] = [];

  constructor(private readonly target: EventTarget | null = typeof window === 'undefined' ? null : window) {
    this.listen('keydown', (e) => {
      const k = e as KeyboardEvent;
      if (isTextEntry(k.target)) return;
      if (this.captured.has(k.code)) k.preventDefault();
      if (!k.repeat) this.press(k.code);
    });
    this.listen('keyup', (e) => this.release((e as KeyboardEvent).code));
    // Keyup never arrives if focus leaves mid-press: release everything.
    this.listen('blur', () => this.releaseAll());
  }

  /** Stops the browser acting on these keys (scrolling, button activation). */
  capture(codes: Iterable<string>): void {
    for (const c of codes) this.captured.add(c);
  }

  isHeld(code: string): boolean {
    return this.down.has(code) || this.tapped.has(code);
  }

  press(code: string): void {
    this.down.add(code);
    this.tapped.add(code);
  }

  release(code: string): void {
    this.down.delete(code);
  }

  releaseAll(): void {
    this.down.clear();
  }

  endTick(): void {
    this.tapped.clear();
  }

  dispose(): void {
    for (const [type, fn] of this.listeners) this.target?.removeEventListener(type, fn);
    this.listeners.length = 0;
  }

  private listen(type: string, fn: (e: Event) => void): void {
    this.target?.addEventListener(type, fn);
    this.listeners.push([type, fn]);
  }
}

function isTextEntry(t: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t instanceof HTMLTextAreaElement) return true;
  return t instanceof HTMLInputElement && !['range', 'checkbox', 'button', 'radio'].includes(t.type);
}
