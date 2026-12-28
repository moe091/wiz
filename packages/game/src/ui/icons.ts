const icon = (paths: string): string =>
  `<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

/** Icons as SVG, drawn in the text colour. */
export const ICONS = {
  /** A chevron with speed lines. */
  dash: icon(`<path stroke-width="4.5" d="M19 13l11 11-11 11"/><path stroke-width="4.5" d="M29 13l11 11-11 11"/>
  <path stroke-width="3" opacity=".75" d="M8 18h9M5 24h14M8 30h9"/>`),
  /** Icicles under a drawn line. */
  spikes: icon(`<path stroke-width="3" opacity=".75" d="M6 15c8-8 14 5 21-1s10-3 15-1"/>
    <path fill="currentColor" stroke-width="2" d="M8 21h7l-3.5 14zM20.500 20h7l-3.5 21zM33 20h7l-3.5 15z"/>`),
  /** A crystal floating over an altar. */
  shrine: icon(`<path fill="currentColor" fill-opacity=".35" stroke-width="3" d="M24 4l8 11-8 13-8-13z"/><path stroke-width="2" d="M16 15h16"/>
    <path fill="currentColor" stroke-width="2.500" d="M13 35h22l3 8H10z"/><path stroke-width="2.500" opacity=".75" d="M7 14v8M41 14v8"/>`),
} as const;
