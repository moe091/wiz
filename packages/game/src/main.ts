import { MAX_NAME_LENGTH, TEST_LOBBY_ID } from '@wiz/protocol';
import { optionsFromUrl, type GameMode } from './launch.js';
import { MainServerClient, mainServerUrl } from './net/index.js';
import { startGame } from './startGame.js';
import { initFullscreen, showMenu } from './ui/index.js';

/** Entry point: the menu, and going between it and a game. */
const ui = document.getElementById('ui')!;
initFullscreen();
// A built page has no debug UI unless the deploy config asks for it, and then starts with it hidden.
const build = { debug: import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'true', clean: import.meta.env.PROD };
const { settings, mode, link, playerName } = optionsFromUrl(new URLSearchParams(location.search), build);
const mainServer = new MainServerClient(mainServerUrl());

const NAME_KEY = 'wiz.name';
let name = playerName ?? localStorage.getItem(NAME_KEY) ?? '';
/** Ends or removes whatever is on screen. */
let leave = (): void => {};

function menu(message = ''): void {
  leave = showMenu(ui, {
    name, message, maxNameLength: MAX_NAME_LENGTH,
    onJoinTest: async (chosen) => {
      name = chosen;
      localStorage.setItem(NAME_KEY, name);
      const { url, ticket } = await mainServer.join(TEST_LOBBY_ID);
      const closeMenu = leave;
      await play({ kind: 'server', url, ticket, link });
      closeMenu();
    },
  });
}

async function play(wanted: GameMode): Promise<void> {
  const sendable = name.replace(/[^\x20-\x7e]/g, '').slice(0, MAX_NAME_LENGTH); // it may come from the URL
  leave = await startGame({ ...settings, mode: wanted, playerName: sendable }, (reason) => menu(reason ?? ''));
}

if (mode) play(mode).catch((e: unknown) => menu(e instanceof Error ? e.message : String(e)));
else menu();

// The browser may keep a page we navigate away from alive, connection and all: leave the game now, start over if we return.
addEventListener('pagehide', () => leave());
addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});

import.meta.hot?.dispose(() => leave());
