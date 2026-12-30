import type { MapLabel } from '@wiz/maps';
import { LocalSession } from '../core/LocalSession.js';
import type { FrameResult } from '../core/GameLoop.js';
import type { GameScene, SceneLayer } from '../render/GameScene.js';
import { CLEAN_VIEW_KEY, isCleanView, setCleanView } from './cleanView.js';
import { DebugKeys } from './DebugKeys.js';
import { DebugOverlay } from './DebugOverlay.js';
import { Hud } from './Hud.js';

export { setCleanView } from './cleanView.js';
export { createLookPanel } from './lookPanel.js';
export { createTuningPanel } from './tuning.js';

export const HELP_HTML = `
<b>Move</b> A/D or ←/→ · <b>Aim</b> W/S or ↑/↓ (dash direction, ↓+jump drops through one-ways)<br>
<b>Jump</b> Space (hold for height; keep holding to flow into levitation) · <b>Dash</b> Shift / J (steer with the direction keys) · <b>Levitate</b> L<br>
<b>Fireball</b> left click (aims at the mouse) or F (aims with the direction keys) · aim at your feet to fireball-jump<br>
<b>Icicles</b> hold right click, draw a line, let go · <b>Other spells</b> Q, E, R or the side buttons of the mouse (aim at the mouse)<br>
<b>U</b> hide or show all debug UI (for recording)<br>
<b>Debug</b> P pause · N step · M slow-mo · Backspace reset · T trail · X clear trail · V velocity · C contacts ·
G grid · B labels · H hitboxes · I interpolation · O camera follow · wheel zoom · 5–9 level look<br>
<b>URL</b> ?offline=1 sandbox with tuning · ?players=2 local 2P · ?net=sim&amp;rtt=120&amp;jitter=20&amp;loss=5&amp;bots=2 simulated server (+ &amp;round=20&amp;break=5) · ?server=ws://localhost:8787 (+ &amp;rtt=120&amp;jitter=20&amp;loss=5 to add lag) · &amp;auto=1 autopilot (auto=move: no shooting) · &amp;gfx=debug hitbox graphics
`;

export const HELP_HTML_2P = `
<b>P1</b> WASD move · Space jump · Left Shift dash · E levitate · F fireball &nbsp;&nbsp;
<b>P2</b> arrows move · Enter / Num0 jump · Right Shift / Num1 dash · / / Num2 levitate · . / Num3 fireball<br>
<b>Debug</b> U hide or show all this · P pause · N step · M slow-mo · Backspace reset · T trail · X clear trail · V velocity · C contacts ·
G grid · B labels · H hitboxes · I interpolation · O camera follow · wheel zoom · 5–9 level look
`;

/**
 * All debug tooling as one scene layer: overlay, HUD and hotkeys. Works with
 * any session; reset is only offered offline. Nothing in core, input or
 * render depends on this module.
 */
export class DebugTools implements SceneLayer {
  readonly overlay: DebugOverlay;
  private readonly hud: Hud;
  private keys: DebugKeys | null = null;

  constructor(labels: readonly MapLabel[], hudRoot: HTMLElement) {
    this.overlay = new DebugOverlay(labels);
    this.hud = new Hud(hudRoot);
  }

  create(scene: GameScene): void {
    this.overlay.create(scene);
    this.hud.create(scene);
    const { loop, camera } = scene;
    const stepper = loop.stepper;
    const o = this.overlay.opts;
    const scales = [1, 0.5, 0.25, 0.1];
    this.keys = new DebugKeys({
      [CLEAN_VIEW_KEY]: () => setCleanView(!isCleanView()),
      KeyP: () => (stepper.paused = !stepper.paused),
      KeyN: () => {
        stepper.paused = true;
        stepper.requestStep();
      },
      KeyM: () => (stepper.timeScale = scales[(scales.indexOf(stepper.timeScale) + 1) % scales.length]!),
      Backspace: () => {
        if (!(loop.session instanceof LocalSession)) return; // online, the server owns the game
        loop.session.reset();
        stepper.reset();
        this.overlay.clearTrails();
      },
      KeyT: () => (o.trail = !o.trail),
      KeyX: () => this.overlay.clearTrails(),
      KeyV: () => (o.velocity = !o.velocity),
      KeyC: () => (o.contacts = !o.contacts),
      KeyG: () => (o.grid = !o.grid),
      KeyB: () => (o.labels = !o.labels),
      KeyH: () => (o.hitboxes = !o.hitboxes),
      KeyI: () => (loop.interpolate = !loop.interpolate),
      KeyO: () => (camera.follow = !camera.follow),
    });
  }

  update(frame: FrameResult, frameMs: number): void {
    if (isCleanView()) return this.overlay.hide(); // the stylesheet hides the panels
    this.overlay.update(frame, frameMs);
    this.hud.update(frame);
  }

  destroy(): void {
    this.keys?.dispose();
  }
}
