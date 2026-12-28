/**
 * What a room can be set up as, and what the people in it can ask for, there and during the match. Shared
 * so that the client offers exactly what the server accepts. The rules are in
 * the server's Room; see docs/GAME_MODE.md.
 */
export interface RoomFormat {
  readonly sides: number;
  /** Players per side. */
  readonly sideSize: number;
}

export const ROOM_FORMATS: readonly RoomFormat[] = [
  { sides: 2, sideSize: 1 },
  { sides: 2, sideSize: 2 },
  { sides: 2, sideSize: 3 },
  { sides: 3, sideSize: 2 },
  { sides: 3, sideSize: 1 },
  { sides: 4, sideSize: 1 },
  { sides: 5, sideSize: 1 },
];
export const DEFAULT_ROOM_FORMAT: RoomFormat = { sides: 2, sideSize: 2 };

export const sameFormat = (a: RoomFormat, b: RoomFormat): boolean => a.sides === b.sides && a.sideSize === b.sideSize;
export const isRoomFormat = (f: RoomFormat): boolean => ROOM_FORMATS.some((g) => sameFormat(f, g));

export type RoomCommand =
  /** Move to another side. Everything else is up to the host. */
  | { readonly kind: 'side'; readonly side: number }
  | { readonly kind: 'format'; readonly format: RoomFormat }
  | { readonly kind: 'addBot'; readonly side: number }
  | { readonly kind: 'removeBot'; readonly playerId: number }
  | { readonly kind: 'start' }
  /** During a match: takes one of the options of a draft. `offer` is the number of the offer it is from. */
  | { readonly kind: 'pick'; readonly offer: number; readonly option: number }
  /** During a draft: takes any upgrade on top of the picks. Only for those the server lets do so, for testing. */
  | { readonly kind: 'take'; readonly upgrade: number };
