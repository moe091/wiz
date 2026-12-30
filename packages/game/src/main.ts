import { MAX_NAME_LENGTH, TEST_LOBBY_ID, type JoinReply } from '@wiz/protocol';
import { EVERYWHERE, Mixer, Volume, allSoundFiles, soundFiles } from './audio/index.js';
import { inviteLink, optionsFromUrl, withInvite, type GameMode } from './launch.js';
import { MainServerClient, mainServerUrl } from './net/index.js';
import { startGame } from './startGame.js';
import { VolumeKeys, initFullscreen, showMenu } from './ui/index.js';

/** Entry point: the menu, and going between it and a game. */
const ui = document.getElementById('ui')!;
initFullscreen();
// A built page has no debug UI unless the deploy config asks for it, and then starts with it hidden.
const build = { debug: import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'true', clean: import.meta.env.PROD };
const { settings, mode, link, playerName, invitedTo } = optionsFromUrl(new URLSearchParams(location.search), build);
const mainServer = new MainServerClient(mainServerUrl());

const volume = new Volume(localStorage), found = soundFiles(allSoundFiles()), mixer = new Mixer(found.files, volume);
if (found.unknown.length > 0) console.warn('[sound] files called after no sound:', found.unknown);
new VolumeKeys(ui, volume);
document.addEventListener('click', (e) => {
  if (e.target instanceof Element && e.target.closest('button')) mixer.play('click', EVERYWHERE);
}, true);

const NAME_KEY = 'wiz.name';
let name = playerName ?? localStorage.getItem(NAME_KEY) ?? '';
/** The match a friend's link leads to, or that we are in: joining again is one click. */
let invite = invitedTo;
/** Ends or removes whatever is on screen. */
let leave = (): void => {};

function menu(message = ''): void {
  leave = showMenu(ui, {
    name, message, volume, maxNameLength: MAX_NAME_LENGTH,
    onJoinTest: (chosen) => join(chosen, () => mainServer.join(TEST_LOBBY_ID)),
    onCreateMatch: (chosen) => join(chosen, () => mainServer.create()),
    onAccept: invite === null ? null : (chosen) => join(chosen, async () => ({ ...await mainServer.join(invite!), lobbyId: invite! })),
  });
}

/** From the menu into a lobby. One with an id is a match that friends can be invited to. */
async function join(chosen: string, ask: () => Promise<JoinReply & { readonly lobbyId?: string }>): Promise<void> {
  name = chosen;
  localStorage.setItem(NAME_KEY, name);
  const { url, ticket, lobbyId } = await ask();
  const closeMenu = leave;
  await play({ kind: 'server', url, ticket, link, invite: lobbyId ? inviteLink(location.href, lobbyId) : null });
  closeMenu();
  setInvite(lobbyId ?? null);
}

/** In the address bar too, so that reloading the page or sharing its address leads back to the match. */
function setInvite(lobbyId: string | null): void {
  invite = lobbyId;
  history.replaceState(null, '', withInvite(location.href, lobbyId));
}

async function play(wanted: GameMode): Promise<void> {
  const sendable = name.replace(/[^\x20-\x7e]/g, '').slice(0, MAX_NAME_LENGTH); // it may come from the URL
  leave = await startGame({ ...settings, mode: wanted, playerName: sendable }, mixer, (reason) => {
    if (reason === null) setInvite(null); // left on purpose
    menu(reason ?? '');
  });
}

if (mode) play(mode).catch((e: unknown) => menu(e instanceof Error ? e.message : String(e)));
else menu();

// The browser may keep a page we navigate away from alive, connection and all: leave the game now, start over if we return.
addEventListener('pagehide', () => leave());
addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});

import.meta.hot?.dispose(() => leave());
