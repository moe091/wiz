/** Visual options still being compared. Each can be switched while playing. */
export const LOOK_OPTIONS = [
  { key: 'hall', label: 'Arches background (off: old one)' },
  { key: 'pitLight', label: 'Purple light from the pit' },
  { key: 'purple', label: 'Purple in the background' },
  { key: 'lamps', label: 'Dark level with lamps' },
] as const;

/** Adjustable light, in percent. */
export const LIGHT_SETTINGS = [
  /** 100: the base strength in Lighting. */
  { key: 'brightness', label: 'brightness', min: 0, max: 250 },
  /** How far light reaches; 100: the base radius in Lighting. */
  { key: 'size', label: 'size', min: 40, max: 200 },
  /** 0: a tight burst around the lamp, 100: an even fade. */
  { key: 'softness', label: 'softness', min: 0, max: 100 },
  /** Away from any lamp. 0: none, 100: black. */
  { key: 'darkness', label: 'darkness', min: 0, max: 100 },
] as const;

/** Colours for the floating specks; with several, the specks are shared out between them. */
export const DUST_COLORS = {
  gold: [0xf3d995],
  purple: [0xc08cff],
  white: [0xffffff],
  green: [0x5cf0a8],
  ember: [0xff9a3d],
  'ice blue': [0x7fd4ff],
  'gold + purple': [0xf3d995, 0xc08cff],
} as const satisfies Record<string, readonly number[]>;

export type DustColor = keyof typeof DUST_COLORS;
export type LookOption = (typeof LOOK_OPTIONS)[number]['key'];
export type LightSetting = (typeof LIGHT_SETTINGS)[number]['key'];
export type LightLook = Readonly<Record<LightSetting, number>>;
export type LevelLook = Readonly<Record<LookOption, boolean>> & { readonly light: LightLook; readonly dust: DustColor };

export const DEFAULT_LOOK: LevelLook = {
  hall: true, pitLight: true, purple: true, lamps: true,
  light: { brightness: 85, size: 80, softness: 35, darkness: 65 },
  dust: 'ember',
};
