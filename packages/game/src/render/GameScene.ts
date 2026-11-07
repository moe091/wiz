import Phaser from 'phaser';
import type { FrameResult, GameLoop } from '../core/GameLoop.js';
import { CameraController } from './CameraController.js';
import { mapBounds } from './draw.js';
import { WorldRenderer } from './WorldRenderer.js';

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

  constructor(readonly loop: GameLoop, private readonly layers: readonly SceneLayer[] = []) {
    super('game');
  }

  create(): void {
    const map = this.loop.session.map;
    this.world = new WorldRenderer(this, map);
    this.camera = new CameraController(this.cameras.main, mapBounds(map));
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => this.camera.zoomBy(dy > 0 ? 0.9 : 1.1));
    for (const l of this.layers) l.create(this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.layers.forEach((l) => l.destroy?.()));
  }

  override update(_time: number, delta: number): void {
    const frame = this.loop.frame(delta);
    this.world.update(frame.view);
    this.camera.update(frame.view, delta);
    for (const l of this.layers) l.update(frame, delta);
  }
}
