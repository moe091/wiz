import type { LampColor } from '@wiz/maps';

/** Colours of the art-deco level look, as CSS colours. A new colour scheme is a new object. */
export interface DecoPalette {
  /** Behind everything. */
  readonly void: string;
  /** Greens from deep shadow to highlight. */
  readonly shade: string;
  readonly dark: string;
  readonly mid: string;
  readonly bright: string;
  readonly glow: string;
  /** Brightest spot on polished green. */
  readonly highlight: string;
  readonly goldDark: string;
  readonly gold: string;
  readonly goldLight: string;
  /** Purple light and glass. */
  readonly accentDark: string;
  readonly accent: string;
  readonly accentLight: string;
  /** What lamps cast, and how the lamp itself glows. */
  readonly lamps: Readonly<Record<LampColor, { readonly cast: string; readonly glow: string }>>;
}

export const EMERALD: DecoPalette = {
  void: '#04100c',
  shade: '#04150f',
  dark: '#0a2b21',
  mid: '#0f4636',
  bright: '#1a6b52',
  glow: '#2f9273',
  highlight: '#8fd6bd',
  goldDark: '#5e4216',
  gold: '#b98d3e',
  goldLight: '#f3d995',
  accentDark: '#35186a',
  accent: '#8a46dc',
  accentLight: '#dcbcff',
  lamps: {
    accent: { cast: '#8a46dc', glow: '#dcbcff' },
    ember: { cast: '#d9661f', glow: '#ffcf9a' },
    ice: { cast: '#1f8fe0', glow: '#b5e2ff' },
    moon: { cast: '#a9b8a0', glow: '#fff6dc' },
  },
};
