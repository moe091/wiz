import type { MapLabel } from '@wiz/maps';
import { LocalSession } from '../core/LocalSession.js';
import type { Session } from '../core/Session.js';
import type { FrameResult } from '../core/GameLoop.js';
import type { GameScene, SceneLayer } from '../render/GameScene.js';
import { DebugKeys } from './DebugKeys.js';
import { DebugOverlay } from './DebugOverlay.js';
import { Hud } from './Hud.js';

export { createTuningPanel } from './tuning.js';

export const HELP_HTML = `
<b>Move</b> A/D or ←/→ · <b>Aim</b> W/S or ↑/↓ (dash direction, ↓+jump drops through one-ways)<br>
<b>Jump</b> Space (hold for height; keep holding after the jump peaks to levitate upward) · <b>Dash</b> Shift / J · <b>Levitate</b> E / L<br>
<b>Debug</b> P pause · N step · M slow-mo · R reset · T trail · X clear trail · V velocity · C contacts ·
G grid · B labels · I interpolation · F camera follow · wheel zoom<br>
<b>URL</b> ?players=2 local 2P · ?net=sim&amp;rtt=120&amp;jitter=20&amp;loss=5&amp;bots=2 simulated server · ?server=ws://localhost:8787
`;

export const HELP_HTML_2P = `
<b>P1</b> WASD move · Space jump · Left Shift dash · E levitate &nbsp;&nbsp;
<b>P2</b> arrows move · Enter / Num0 jump · Right Shift / Num1 dash · / / Num2 levitate<br>
<b>Debug</b> P pause · N step · M slow-mo · R reset · T trail · X clear trail · V velocity · C contacts ·
G grid · B labels · I interpolation · F camera follow · wheel zoom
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

  constructor(private readonly session: Session, labels: readonly MapLabel[], hudRoot: HTMLElement) {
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
      KeyP: () => (stepper.paused = !stepper.paused),
      KeyN: () => {
        stepper.paused = true;
        stepper.requestStep();
      },
      KeyM: () => (stepper.timeScale = scales[(scales.indexOf(stepper.timeScale) + 1) % scales.length]!),
      KeyR: () => {
        if (!(this.session instanceof LocalSession)) return; // online, the server owns the game
        this.session.reset();
        stepper.reset();
        this.overlay.clearTrails();
      },
      KeyT: () => (o.trail = !o.trail),
      KeyX: () => this.overlay.clearTrails(),
      KeyV: () => (o.velocity = !o.velocity),
      KeyC: () => (o.contacts = !o.contacts),
      KeyG: () => (o.grid = !o.grid),
      KeyB: () => (o.labels = !o.labels),
      KeyI: () => (loop.interpolate = !loop.interpolate),
      KeyF: () => (camera.follow = !camera.follow),
    });
  }

  update(frame: FrameResult): void {
    this.overlay.update(frame);
    this.hud.update(frame);
  }

  destroy(): void {
    this.keys?.dispose();
  }
}
