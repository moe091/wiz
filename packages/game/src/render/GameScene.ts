import Phaser from 'phaser';
import type { MapLamp } from '@wiz/maps';
import type { FrameResult, GameLoop } from '../core/GameLoop.js';
import { CameraController } from './CameraController.js';
import { mapBounds, toPx } from './draw.js';
import { EffectsRenderer } from './EffectsRenderer.js';
import { PLAYER_CHARACTER } from './anim/characters.js';
import { loadCharacter } from './players/SpriteBodies.js';
import { DEFAULT_LOOK, type LevelLook } from './world/scenery/look.js';
import { WorldRenderer, type GraphicsMode } from './WorldRenderer.js';

/**
 * Optional extra drawing/UI attached to the scene (debug overlay, HUD, and
 * later the real game HUD). Layers read frames; they never drive the loop.
 */
export interface SceneLayer {
  create(scene: GameScene): void;
  update(frame: FrameResult, frameMs: number): void;
  destroy?(): void;
}

/**
 * Thin Phaser adapter: each frame, advance the loop, then hand the result to
 * the world renderer, the camera and any layers.
 */
export class GameScene extends Phaser.Scene {
  world!: WorldRenderer;
  camera!: CameraController;
  effects!: EffectsRenderer;
  private lastView: FrameResult['view'] | null = null;
  private look: LevelLook = DEFAULT_LOOK;

  constructor(
    readonly loop: GameLoop,
    private readonly layers: readonly SceneLayer[] = [],
    private readonly graphics: GraphicsMode = 'sprites',
    private readonly lamps: readonly MapLamp[] = [],
  ) {
    super('game');
  }

  preload(): void {
    if (this.graphics === 'sprites') loadCharacter(this, PLAYER_CHARACTER);
  }

  create(): void {
    const map = this.loop.session.map;
    this.world = new WorldRenderer(this, map, this.graphics, PLAYER_CHARACTER, this.lamps);
    this.world.setLook(this.look);
    this.camera = new CameraController(this.cameras.main, mapBounds(map));
    this.effects = new EffectsRenderer(this);
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => this.camera.zoomBy(dy > 0 ? 0.9 : 1.1));
    for (const l of this.layers) l.create(this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.layers.forEach((l) => l.destroy?.()));
  }

  /** Switches level visuals; can be called before the scene has started. */
  setLook(look: LevelLook): void {
    this.look = look;
    (this.world as WorldRenderer | undefined)?.setLook(look); // not there yet: create() applies it
  }

  override update(_time: number, delta: number): void {
    const frame = this.loop.frame(delta);
    this.lastView = frame.view;
    this.world.update(frame.view, delta);
    this.effects.update(frame.view, frame.events);
    this.camera.update(frame.view, delta);
    this.world.updateScenery(frame.view, this.cameras.main);
    for (const l of this.layers) l.update(frame, delta);
  }

  /**
   * What a player sees as drawn, in world pixels: its own hand and the
   * nearest live opponent's centre. For the autopilot test input; null before
   * the first frame or while the player is dead.
   */
  surroundings(playerId: number): { self: { x: number; y: number }; target: { x: number; y: number } | null } | null {
    const v = this.lastView;
    const me = v?.players.get(playerId);
    if (!v || !me || me.state.respawnTicks > 0) return null;
    const w = toPx(v.playerConfig.width), h = toPx(v.playerConfig.height);
    const self = { x: me.x + w / 2, y: me.y + h / 3 };
    let target: { x: number; y: number } | null = null;
    let best = Infinity;
    for (const [id, p] of v.players) {
      if (id === playerId || p.state.respawnTicks > 0) continue;
      const c = { x: p.x + w / 2, y: p.y + h / 2 };
      const d = Math.hypot(c.x - self.x, c.y - self.y);
      if (d < best) [best, target] = [d, c];
    }
    return { self, target };
  }

  /**
   * Where a player's spells come from, in client (CSS) pixels: the input
   * layer aims the mouse relative to this. Null before the first frame or
   * if the player isn't in the view.
   */
  aimOrigin(playerId: number): { x: number; y: number } | null {
    const v = this.lastView;
    const pose = v?.players.get(playerId);
    if (!v || !pose) return null;
    const wx = pose.x + toPx(v.playerConfig.width) / 2, wy = pose.y + toPx(v.playerConfig.height) / 3;
    const cam = this.cameras.main;
    const bounds = this.game.canvas.getBoundingClientRect();
    const scale = bounds.width / this.scale.width;
    return {
      x: bounds.left + (cam.x + (wx - cam.worldView.x) * cam.zoom) * scale,
      y: bounds.top + (cam.y + (wy - cam.worldView.y) * cam.zoom) * scale,
    };
  }
}
