import { el } from './dom.js';

export interface MenuOptions {
  readonly name: string;
  readonly maxNameLength: number;
  /** Shown under the buttons: why the last game ended, say. */
  readonly message?: string;
  /** Joins the test lobby. If it fails, the menu stays and shows why. */
  readonly onJoinTest: (name: string) => Promise<void>;
}

/** Planned, but nothing behind them yet. */
const COMING_LATER = ['Create Custom Lobby', 'Character Customization', 'Queue 1v1', 'Queue 2v2', 'Queue 3v3', 'Queue FFA'];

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

  const join = el('button', 'menu-button primary', 'Join Test Lobby');
  join.type = 'submit';
  const later = COMING_LATER.map((label) => {
    const b = el('button', 'menu-button', label);
    b.type = 'button';
    b.disabled = true;
    b.title = 'Not available yet';
    return b;
  });
  const message = el('p', 'menu-message', o.message ?? '');
  message.setAttribute('role', 'status');

  const form = el('form', 'menu-card',
    el('h1', '', 'WIZ'),
    el('p', 'menu-version', 'DEVELOPMENT VERSION'),
    el('label', 'menu-field', 'Name', name),
    join, ...later, message,
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (join.disabled) return;
    join.disabled = true;
    message.textContent = 'Joining…';
    o.onJoinTest(name.value.trim()).catch((err: unknown) => {
      message.textContent = err instanceof Error ? err.message : String(err);
      join.disabled = false;
    });
  });

  const menu = el('div', 'menu', form);
  root.append(menu);
  name.focus();
  return () => menu.remove();
}
