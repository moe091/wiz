import Phaser from 'phaser';
import type { RenderView } from '../core/RenderView.js';
import { toPx, type Rect } from './draw.js';

export interface CameraOptions {
  /** Zoom when following one player, before the user's wheel zoom. */
  readonly baseZoom: number;
  readonly minZoom: number;
  readonly maxZoom: number;
  /** How far the user may zoom either way, as a fraction. Players can, so nobody gains by hacking it in. */
  readonly userRange: number;
  /** Pixels kept around the group when framing several players. */
  readonly margin: number;
  /** Fraction of the remaining distance covered per 1/60 s. */
  readonly smoothing: number;
}

const DEFAULTS: CameraOptions = { baseZoom: 1.125, minZoom: 0.25, maxZoom: 4, userRange: 0.4, margin: 160, smoothing: 0.15 };

/**
 * Keeps the local players in view: follows one, or frames the group and
 * zooms out to fit when there are several (local multiplayer).
 */
export class CameraController {
  follow = true;
  /** Multiplier from the mouse wheel. */
  userZoom = 1;
  private cx = 0;
  private cy = 0;
  private zoom: number;
  private placed = false;
  private readonly opts: CameraOptions;

  constructor(private readonly cam: Phaser.Cameras.Scene2D.Camera, private readonly world: Rect, options: Partial<CameraOptions> = {}) {
    this.opts = { ...DEFAULTS, ...options };
    this.zoom = this.opts.baseZoom;
    cam.setBounds(world.x - 200, world.y - 200, world.w + 400, world.h + 400);
  }

  zoomBy(factor: number): void {
    const { userRange } = this.opts;
    this.userZoom = Phaser.Math.Clamp(this.userZoom * factor, 1 - userRange, 1 + userRange);
  }

  /** Go straight to the players next frame, rather than glide there from wherever this is. */
  snap(): void {
    this.placed = false;
  }

  get currentZoom(): number {
    return this.cam.zoom;
  }

  update(view: RenderView, frameMs: number): void {
    if (!this.follow) return;
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of view.localPlayerIds) {
      const p = view.players.get(id);
      if (!p) continue;
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x + w);
      y1 = Math.max(y1, p.y + h);
    }
    if (x0 === Infinity) {
      if (!this.placed) this.showLevel();
      return;
    }

    const { baseZoom, minZoom, maxZoom, margin, smoothing } = this.opts;
    const fit = Math.min(this.cam.width / (x1 - x0 + margin * 2), this.cam.height / (y1 - y0 + margin * 2));
    const targetZoom = Phaser.Math.Clamp(Math.min(baseZoom, fit) * this.userZoom, minZoom, maxZoom);
    const tx = (x0 + x1) / 2, ty = (y0 + y1) / 2;

    if (!this.placed) {
      this.cx = tx;
      this.cy = ty;
      this.zoom = targetZoom;
      this.placed = true;
    } else {
      const k = 1 - Math.pow(1 - smoothing, frameMs / (1000 / 60)); // frame-rate independent
      this.cx += (tx - this.cx) * k;
      this.cy += (ty - this.cy) * k;
      this.zoom += (targetZoom - this.zoom) * k;
    }
    this.cam.setZoom(this.zoom);
    this.cam.centerOn(this.cx, this.cy);
  }

  /** Nobody to follow yet: the whole level. */
  private showLevel(): void {
    const { x, y, w, h } = this.world;
    this.cam.setZoom(Phaser.Math.Clamp(Math.min(this.cam.width / w, this.cam.height / h), this.opts.minZoom, this.opts.baseZoom));
    this.cam.centerOn(x + w / 2, y + h / 2);
  }
}
