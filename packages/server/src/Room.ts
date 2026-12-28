import { DEFAULT_ROOM_FORMAT, isRoomFormat, type RoomFormat } from '@wiz/protocol';

interface Seat {
  side: number;
  bot: boolean;
}

/**
 * Who is on which side of a match, who is the host, and how big the sides
 * are. Only the bookkeeping, by player id: it knows nothing of connections
 * or rounds, and says which bots have to go when people need their places.
 *
 * Bots always make room for people. Sides may be of different sizes.
 */
export class Room {
  private current: RoomFormat = DEFAULT_ROOM_FORMAT;
  /** People are in the order in which they came. */
  private readonly seats = new Map<number, Seat>();

  get format(): RoomFormat {
    return this.current;
  }

  get capacity(): number {
    return this.current.sides * this.current.sideSize;
  }

  /** How many players the largest side has now. */
  get largestSide(): number {
    return Math.max(0, ...Array.from({ length: this.current.sides }, (_, side) => [...this.seats.values()].filter((s) => s.side === side).length));
  }

  /** Whoever has been here longest, or -1 when there are only bots. */
  get hostId(): number {
    return this.people()[0]?.[0] ?? -1;
  }

  /** At least two sides have someone on them. */
  get canStart(): boolean {
    return new Set([...this.seats.values()].map((s) => s.side)).size >= 2;
  }

  sideOf(id: number): number {
    return this.seats.get(id)?.side ?? -1;
  }

  /** The side a newcomer should go to: the one with the fewest players that isn't full, or -1. */
  freeSide(): number {
    let best = -1;
    for (let side = 0; side < this.current.sides; side++) {
      if (this.isFree(side) && (best < 0 || this.count(side) < this.count(best))) best = side;
    }
    return best;
  }

  isFree(side: number): boolean {
    return Number.isInteger(side) && side >= 0 && side < this.current.sides && this.count(side) < this.current.sideSize;
  }

  /** A bot whose place a person can have, or -1. */
  spareBot(side = -1): number {
    return [...this.seats].filter(([, s]) => s.bot && (side < 0 || s.side === side)).at(-1)?.[0] ?? -1;
  }

  /** @param side must be free */
  sit(id: number, side: number, bot: boolean): void {
    if (!this.isFree(side)) throw new Error(`side ${side} is full`);
    this.seats.delete(id);
    this.seats.set(id, { side, bot });
  }

  /** The place goes to a person or a bot, who keeps its id. */
  handOver(id: number, bot: boolean): void {
    const seat = this.seats.get(id);
    if (!seat) return;
    this.seats.delete(id); // to the end: the newest
    this.seats.set(id, { ...seat, bot });
  }

  leave(id: number): void {
    this.seats.delete(id);
  }

  isBot(id: number): boolean {
    return this.seats.get(id)?.bot ?? false;
  }

  /**
   * Moves someone to another side.
   * @returns the bots that have to leave for it, or null if there is no place
   */
  move(id: number, side: number): number[] | null {
    const seat = this.seats.get(id);
    if (!seat || seat.side === side) return null;
    const gone: number[] = [];
    if (!this.isFree(side)) {
      const bot = this.spareBot(side);
      if (bot < 0) return null;
      this.seats.delete(bot);
      gone.push(bot);
    }
    seat.side = side;
    return gone;
  }

  /**
   * Changes how many sides there are and how big. Everybody stays where they
   * are if they can.
   * @returns the bots that no longer fit, or null if the people wouldn't
   */
  setFormat(format: RoomFormat): number[] | null {
    if (!isRoomFormat(format) || this.people().length > format.sides * format.sideSize) return null;
    this.current = format;
    const before = [...this.seats];
    this.seats.clear();
    const homeless: [number, Seat][] = [], gone: number[] = [];
    const place = (all: [number, Seat][]): void => {
      for (const [id, seat] of all) {
        if (this.isFree(seat.side)) this.seats.set(id, seat);
        else homeless.push([id, seat]);
      }
      for (const [id, seat] of homeless.splice(0)) {
        const side = this.freeSide();
        if (side < 0) gone.push(id);
        else this.seats.set(id, { ...seat, side });
      }
    };
    place(before.filter(([, s]) => !s.bot)); // people first
    place(before.filter(([, s]) => s.bot));
    // The host is whoever comes first, so put them back in their order.
    const order = before.map(([id]) => id), sorted = [...this.seats].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
    this.seats.clear();
    for (const [id, seat] of sorted) this.seats.set(id, seat);
    return gone;
  }

  private count(side: number): number {
    return [...this.seats.values()].filter((s) => s.side === side).length;
  }

  private people(): [number, Seat][] {
    return [...this.seats].filter(([, s]) => !s.bot);
  }
}
