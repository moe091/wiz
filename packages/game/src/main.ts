import Phaser from 'phaser';
import { getMap } from '@wiz/maps';
import { GameLoop, LocalSession } from './core/index.js';
import { DebugTools, HELP_HTML, HELP_HTML_2P, createTuningPanel } from './debug/index.js';
import { KEYS_SHARED_LEFT, KEYS_SHARED_RIGHT, KEYS_SOLO, KeyboardDevice, KeyboardSource, LocalInputs } from './input/index.js';
import { GameScene } from './render/GameScene.js';

/**
 * Composition root: the only module that knows every layer. Choosing a
 * different session (online, replay) or input source happens here and
 * nowhere else.
 */
const $ = (id: string): HTMLElement => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
const map = getMap(params.get('map') ?? 'playground');
const players = params.get('players') === '2' ? 2 : 1;

const keyboard = new KeyboardDevice(window);
const sources = players === 2
  ? [new KeyboardSource(keyboard, KEYS_SHARED_LEFT), new KeyboardSource(keyboard, KEYS_SHARED_RIGHT)]
  : [new KeyboardSource(keyboard, KEYS_SOLO)];
const inputs = new LocalInputs(sources, [keyboard]);

let session: LocalSession | null = null;
const tuning = createTuningPanel($('panel'), {
  onChange: (overrides) => {
    try {
      session?.reconfigure(overrides);
    } catch (e) {
      console.error('[tuning]', e instanceof Error ? e.message : e);
    }
  },
});
session = new LocalSession({ map: map.def, localPlayers: players, config: tuning.overrides });

const loop = new GameLoop(session, inputs, undefined, () => performance.now());
$('help').innerHTML = players === 2 ? HELP_HTML_2P : HELP_HTML;

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#1d212b',
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  scene: [new GameScene(loop, [new DebugTools(session, map, $('hud'))])],
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    game.destroy(true);
    inputs.dispose();
  });
}

// Dev-only handle for poking at the running game from the console.
if (import.meta.env.DEV) Object.assign(window, { wiz: { loop, session, inputs, game } });
