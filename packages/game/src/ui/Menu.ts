import { el } from './dom.js';
import { volumeSlider, type VolumeSetting } from './VolumeControl.js';
import { FULLSCREEN_HOTKEY, canFullscreen, isFullscreen, toggleFullscreen } from './fullscreen.js';

export interface MenuOptions {
  readonly name: string;
  readonly maxNameLength: number;
  /** Shown under the buttons: why the last game ended, say. */
  readonly message?: string;
  readonly volume: VolumeSetting;
  /** What the buttons do. If it fails, the menu stays and shows why. */
  readonly onJoinTest: (name: string) => Promise<void>;
  readonly onCreateMatch: (name: string) => Promise<void>;
  /** Joins the match we were invited to; null without an invitation. */
  readonly onAccept: ((name: string) => Promise<void>) | null;
}

/** Planned, but nothing behind them yet. */
const COMING_LATER = ['Character Customization', 'Queue 1v1', 'Queue 2v2', 'Queue 3v3', 'Queue FFA'];

/** What a new player needs to know: keys (one box each), then what they do. Matches KEYS_SOLO and MOUSE_SOLO. */
const CONTROLS: readonly (readonly [keys: readonly string[], action: string, hint?: string])[] = [
  [['A', 'D'], 'Move'],
  [['Space'], 'Jump', 'Hold to go higher, then levitate, which uses mana'],
  [['Shift'], 'Dash', 'Steer with W A S D'],
  [['Left click'], 'Fireball', 'Aim at your feet to blast yourself up'],
  [['Right click'], 'Slash', 'Short range: stops people in their tracks and destroys fireballs, which halves its cooldown and makes your next fireball stronger'],
  [['Q', 'E', 'R'], 'More spells', 'Once you have picked some. Aim with the mouse. Its side buttons work for Q and E too'],
  [['-', '+'], 'Volume'],
  [['Tab'], 'Scores'],
  [['Esc'], 'Leave the match', 'In full screen, press it twice'],
  [FULLSCREEN_HOTKEY.split('+'), 'Full screen'],
];

function controls(): HTMLElement {
  return el('section', 'menu-controls', el('h2', '', 'Controls'), el('dl', '', ...CONTROLS.flatMap(([keys, action, hint]) => [
    el('dt', '', ...keys.map((k) => el('kbd', '', k))),
    el('dd', '', action, ...(hint ? [el('small', '', hint)] : [])),
  ])));
}

/** The main menu. Returns a function that removes it. */
export function showMenu(root: HTMLElement, o: MenuOptions): () => void {
  const name = el('input', 'menu-name');
  name.value = o.name;
  name.maxLength = o.maxNameLength;
  name.placeholder = 'Player';
  name.spellcheck = false;
  name.autocomplete = 'off';
  // The protocol carries plain ASCII names.
  name.addEventListener('input', () => {
    const clean = name.value.replace(/[^\x20-\x7e]/g, '');
    if (clean !== name.value) name.value = clean;
  });

  const starts: HTMLButtonElement[] = [];
  /** A button that starts a game. The first is the main one, which Enter presses. */
  const startButton = (label: string, busy: string, action: (name: string) => Promise<void>): void => {
    const b = el('button', starts.length === 0 ? 'menu-button primary' : 'menu-button', label);
    b.type = starts.length === 0 ? 'submit' : 'button';
    b.addEventListener('click', (e) => {
      e.preventDefault();
      for (const other of starts) other.disabled = true;
      message.textContent = busy;
      action(name.value.trim()).catch((err: unknown) => {
        message.textContent = err instanceof Error ? err.message : String(err);
        for (const other of starts) other.disabled = false;
      });
    });
    starts.push(b);
  };
  if (o.onAccept) startButton('Join Your Friend\'s Match', 'Joining…', o.onAccept);
  startButton('Create Match', 'Creating…', o.onCreateMatch);
  startButton('Join Test Lobby', 'Joining…', o.onJoinTest);
  const later = COMING_LATER.map((label) => {
    const b = el('button', 'menu-button', label);
    b.type = 'button';
    b.disabled = true;
    b.title = 'Not available yet';
    return b;
  });
  const full = el('button', 'menu-button');
  full.type = 'button';
  full.hidden = !canFullscreen();
  full.addEventListener('click', toggleFullscreen);
  const labelFull = (): void => full.replaceChildren(isFullscreen() ? 'Leave Full Screen' : 'Full Screen');
  labelFull();
  document.addEventListener('fullscreenchange', labelFull);

  const volume = volumeSlider(o.volume);

  const message = el('p', 'menu-message', o.message ?? '');
  message.setAttribute('role', 'status');

  const form = el('form', 'menu-card',
    el('h1', '', 'WIZ'),
    el('p', 'menu-version', 'DEVELOPMENT VERSION'),
    el('label', 'menu-field', 'Name', name),
    ...starts, full, volume.element, ...later, message,
  );
  form.addEventListener('submit', (e) => e.preventDefault()); // Enter clicks the submit button

  const menu = el('div', 'menu', el('div', 'menu-columns', form, controls()));
  root.append(menu);
  name.focus();
  return () => {
    document.removeEventListener('fullscreenchange', labelFull);
    volume.dispose();
    menu.remove();
  };
}
