/*
 * Clean view: the game as players will see it, without any debug panels or
 * overlays. The default in a built page. A class on <body>, so the stylesheet hides the
 * panels and the choice outlives levels and rounds.
 */
const CLASS = 'clean-view';

/** Switches it on and off. The only debug key that works while it is on, so no other can spoil a recording. */
export const CLEAN_VIEW_KEY = 'KeyU';

export const isCleanView = (): boolean => document.body.classList.contains(CLASS);

export function setCleanView(on: boolean): void {
  document.body.classList.toggle(CLASS, on);
}
