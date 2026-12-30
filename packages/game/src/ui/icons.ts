const icon = (paths: string): string =>
  `<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const mouse = (button: string): string =>
  icon(`<path fill="var(--gold-light)" stroke-width="0" d="${button}"/><path stroke-width="3" d="M22 6h4a10 10 0 0 1 10 10v14a12 12 0 0 1-24 0V16A10 10 0 0 1 22 6zM12 20h24M24 6v14"/>`);

/** The same with a button on its left side lit up: the one further back, or further forward. */
const mouseSide = (y: number): string =>
  icon(`<path stroke-width="3" d="M24 6h4a10 10 0 0 1 10 10v14a12 12 0 0 1-24 0V16A10 10 0 0 1 24 6zM14 17h24M26 6v11"/>
    ${[21, 30].map((at) => `<path fill="${at === y ? 'var(--gold-light)' : 'none'}" stroke-width="2" d="M9 ${at}h6v7h-6z"/>`).join('')}`);

/** Icons as SVG, drawn in the text colour. */
export const ICONS = {
  /** A chevron with speed lines. */
  dash: icon(`<path stroke-width="4.5" d="M19 13l11 11-11 11"/><path stroke-width="4.5" d="M29 13l11 11-11 11"/>
  <path stroke-width="3" opacity=".75" d="M8 18h9M5 24h14M8 30h9"/>`),
  /** A ball of fire, flying down to the left with its tail behind it. */
  fireball: icon(`<circle cx="18" cy="30" r="10" fill="currentColor" stroke-width="2"/>
    <path stroke-width="4" d="M27 17l8-8M33 25l9-9"/><path stroke-width="3" opacity=".75" d="M19 13l4-4M36 33l4-4"/>`),
  /** Icicles under a drawn line. */
  icicles: icon(`<path stroke-width="3" opacity=".75" d="M6 15c8-8 14 5 21-1s10-3 15-1"/>
    <path fill="currentColor" stroke-width="2" d="M8 21h7l-3.5 14zM20.500 20h7l-3.5 21zM33 20h7l-3.5 15z"/>`),
  /** An arrow driven into the ground, which breaks open. */
  slam: icon(`<path stroke-width="4.5" d="M13 19l11 12 11-12"/><path stroke-width="4.5" d="M24 6v20"/>
    <path stroke-width="3" d="M8 40h32"/><path stroke-width="3" opacity=".75" d="M9 33l-4-5M39 33l4-5"/>`),
  /** A cone of energy bursting out of a point. */
  torrent: icon(`<path fill="currentColor" fill-opacity=".35" stroke-width="3" d="M9 39L20 7a30 30 0 0 1 21 21z"/>
    <path stroke-width="3" d="M9 39l11-13 0-5 7-6M9 39l14-7 3-5 8-1"/><circle cx="9" cy="39" r="3.500" fill="currentColor" stroke-width="1"/>`),
  /** A thick beam shooting out of a point. */
  laser: icon(`<path stroke-width="9" opacity=".45" d="M12 36L39 9"/><path stroke-width="3.500" d="M12 36L42 6"/><circle cx="11" cy="37" r="5" fill="currentColor" stroke-width="1"/>
    <path stroke-width="3" opacity=".75" d="M8 22l2 4M26 40l-4-2"/>`),
  /** A crescent flying to the upper right. */
  slash: icon(`<path fill="currentColor" stroke-width="2" d="M14 6c20 2 28 12 28 28-4-13-12-22-28-28z"/>
    <path stroke-width="3" opacity=".75" d="M8 18c9 3 17 10 21 21M6 29c6 2 10 6 13 12"/>`),
  /** A mouse with one button lit up. */
  mouseLeft: mouse('M24 6v14H12v-4a10 10 0 0 1 10-10z'),
  mouseRight: mouse('M24 6v14h12v-4a10 10 0 0 0-10-10z'),
  mouseMiddle: mouse('M21 9h6v11h-6z'),
  mouseForward: mouseSide(21),
  mouseBack: mouseSide(30),
} as const;
