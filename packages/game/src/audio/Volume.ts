const KEY = 'wiz.volume';
const DEFAULT = 0.5;

/** Where it is remembered: localStorage. */
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** How loud the player wants the game, 0 to 1. Remembered. */
export class Volume {
  private current: number;
  private readonly listeners = new Set<(value: number) => void>();

  constructor(private readonly store: Store) {
    const saved = store.getItem(KEY), value = Number(saved);
    this.current = saved !== null && value >= 0 && value <= 1 ? value : DEFAULT;
  }

  get value(): number {
    return this.current;
  }

  set(value: number): void {
    this.current = Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
    this.store.setItem(KEY, String(this.current));
    for (const f of this.listeners) f(this.current);
  }

  /** Calls `f` whenever it changes, until the returned function is called. */
  onChange(f: (value: number) => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
}
