/** What players see of a mode or a side. The rules are on the server. */
const MODE_NAMES: Readonly<Record<string, string>> = { ffa: 'Free-for-All', shrines: 'Ascendancy' };

export const modeName = (modeId: string): string => MODE_NAMES[modeId] ?? modeId;

export interface SideLook {
  readonly name: string;
  readonly color: number;
}

const SIDES: readonly SideLook[] = [
  { name: 'Crimson', color: 0xff5f52 },
  { name: 'Azure', color: 0x4da6ff },
  { name: 'Amber', color: 0xffc233 },
  { name: 'Violet', color: 0xb98aff },
  { name: 'Jade', color: 0x52e08a },
];

/** Shrines that no side is close to claiming. */
export const SHRINE_COLOR = 0xa845ff;
export const SHRINE_CSS = '#c98bff';

/** How a side is shown, everywhere: players, names, scores. */
export const sideLook = (side: number): SideLook => SIDES[side % SIDES.length]!;
export const sideCss = (side: number): string => `#${sideLook(side).color.toString(16).padStart(6, '0')}`;
