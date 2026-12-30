import type { InputDevice } from '../InputSource.js';

/** The buttons on the side (back and forward), with which the browser would leave the page. */
const leavesPage = (e: Event): boolean => (e as MouseEvent).button === 3 || (e as MouseEvent).button === 4;

/**
 * Mouse position (client pixels) and buttons from DOM pointer events.
 * Clicks are latched like keys, so a click shorter than a tick still casts.
 */
export class PointerDevice implements InputDevice {
  x = 0;
  y = 0;
  /** Increments whenever the pointer moves; lets sources tell mouse from keyboard aiming. */
  moves = 0;
  /** The last press was on the surface, so its context menu (opened wherever the button is let go) is ours to stop. */
  private pressedHere = false;
  private readonly down = new Set<number>();
  private readonly tapped = new Set<number>();
  private readonly listeners: [EventTarget, string, (e: Event) => void, boolean][] = [];

  /** `surface` receives presses (the game canvas container), so clicks on UI panels don't cast. */
  constructor(surface: EventTarget | null, target: EventTarget | null = typeof window === 'undefined' ? null : window) {
    if (target) {
      this.listen(target, 'pointermove', (e) => {
        const p = e as PointerEvent;
        this.x = p.clientX;
        this.y = p.clientY;
        this.moves++;
      });
      // Mouse events for buttons: pointerdown/up only report the first one down and the last one up.
      this.listen(target, 'mouseup', (e) => this.release((e as MouseEvent).button));
      this.listen(target, 'mousedown', () => (this.pressedHere = false), true); // before the surface hears of it
      for (const type of ['mousedown', 'mouseup', 'auxclick']) this.listen(target, type, (e) => leavesPage(e) && e.preventDefault(), true); // wherever they are pressed
      this.listen(target, 'contextmenu', (e) => {
        if (this.pressedHere) e.preventDefault();
      });
      this.listen(target, 'blur', () => this.down.clear());
    }
    if (surface) {
      this.listen(surface, 'mousedown', (e) => {
        this.pressedHere = true;
        this.press((e as MouseEvent).button);
      });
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
    for (const [t, type, fn, capture] of this.listeners) t.removeEventListener(type, fn, capture);
    this.listeners.length = 0;
  }

  private listen(t: EventTarget, type: string, fn: (e: Event) => void, capture = false): void {
    t.addEventListener(type, fn, capture);
    this.listeners.push([t, type, fn, capture]);
  }
}
