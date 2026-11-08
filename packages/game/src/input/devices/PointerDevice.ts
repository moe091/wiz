import type { InputDevice } from '../InputSource.js';

/**
 * Mouse position (client pixels) and buttons from DOM pointer events.
 * Clicks are latched like keys, so a click shorter than a tick still casts.
 */
export class PointerDevice implements InputDevice {
  x = 0;
  y = 0;
  /** Increments whenever the pointer moves; lets sources tell mouse from keyboard aiming. */
  moves = 0;
  private readonly down = new Set<number>();
  private readonly tapped = new Set<number>();
  private readonly listeners: [EventTarget, string, (e: Event) => void][] = [];

  /** `surface` receives presses (the game canvas container), so clicks on UI panels don't cast. */
  constructor(surface: EventTarget | null, target: EventTarget | null = typeof window === 'undefined' ? null : window) {
    if (target) {
      this.listen(target, 'pointermove', (e) => {
        const p = e as PointerEvent;
        this.x = p.clientX;
        this.y = p.clientY;
        this.moves++;
      });
      this.listen(target, 'pointerup', (e) => this.release((e as PointerEvent).button));
      this.listen(target, 'blur', () => this.down.clear());
    }
    if (surface) {
      this.listen(surface, 'pointerdown', (e) => this.press((e as PointerEvent).button));
      // Right button casts too: keep the browser menu out of the way.
      this.listen(surface, 'contextmenu', (e) => e.preventDefault());
    }
  }

  isHeld(button: number): boolean {
    return this.down.has(button) || this.tapped.has(button);
  }

  press(button: number): void {
    this.down.add(button);
    this.tapped.add(button);
  }

  release(button: number): void {
    this.down.delete(button);
  }

  endTick(): void {
    this.tapped.clear();
  }

  dispose(): void {
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn);
    this.listeners.length = 0;
  }

  private listen(t: EventTarget, type: string, fn: (e: Event) => void): void {
    t.addEventListener(type, fn);
    this.listeners.push([t, type, fn]);
  }
}
