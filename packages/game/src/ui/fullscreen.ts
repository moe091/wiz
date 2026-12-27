/*
 * Full screen for the whole page, so it lasts from the menu into a game and
 * back. Browsers only allow it in answer to a click or key press.
 */

export const FULLSCREEN_HOTKEY = 'Alt+Enter';

/** The browser may tell us about Esc just after it has used it to leave full screen. */
const ESC_GRACE_MS = 300;
let leftAt = -Infinity;

export const canFullscreen = (): boolean => document.fullscreenEnabled;
export const isFullscreen = (): boolean => document.fullscreenElement !== null;

export function toggleFullscreen(): void {
  const done = isFullscreen() ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  done.catch((e: unknown) => console.warn('full screen refused:', e));
}

/** Whether an Esc press just now belongs to the browser, which leaves full screen with it. */
export const escLeavesFullscreen = (): boolean => isFullscreen() || performance.now() - leftAt < ESC_GRACE_MS;

/** Call once, when the page starts. */
export function initFullscreen(): void {
  document.addEventListener('fullscreenchange', () => {
    if (!isFullscreen()) leftAt = performance.now();
  });
  // Captured first, or Enter would also press whatever has the focus.
  window.addEventListener('keydown', (e) => {
    if (!e.altKey || e.code !== 'Enter' || !canFullscreen()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) toggleFullscreen();
  }, true);
}
