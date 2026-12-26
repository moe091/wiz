import type Phaser from 'phaser';
import type { MapLamp } from '@wiz/maps';
import type { CompiledMap } from '@wiz/sim';
import type { RenderView } from '../../../core/RenderView.js';
import { makeCanvas, type Ctx, type Materials } from '../../deco/materials.js';

/** The part of the world on screen this frame: centre and size in world px. */
export interface Visible {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The level being drawn. */
export interface LevelContext {
  readonly scene: Phaser.Scene;
  readonly map: CompiledMap;
  readonly lamps: readonly MapLamp[];
}

export interface SceneryContext extends LevelContext {
  readonly materials: Materials;
}

/** One piece of level decoration. Purely visual. */
export interface Scenery {
  /** Called after the camera has moved, so nothing trails a frame behind it. */
  update(view: RenderView, visible: Visible, timeMs: number): void;
}

/** Decoration that can be turned off. */
export interface Switchable extends Scenery {
  setVisible(on: boolean): void;
}

/** Registers a painted canvas as a texture and returns its key. */
export function texture(scene: Phaser.Scene, key: string, w: number, h: number, paint: (ctx: Ctx) => void): string {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, makeCanvas(w, h, paint));
  return key;
}

/** Soft white spot, tinted and blended additively wherever light is needed. */
export function glowTexture(scene: Phaser.Scene): string {
  const key = 'scenery-glow', size = 256, r = size / 2;
  if (scene.textures.exists(key)) return key;
  return texture(scene, key, size, size, (ctx) => {
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.5)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

export const hex = (css: string): number => Number.parseInt(css.slice(1), 16);

/** Where something at `at` is drawn when it scrolls at `factor` of the level's speed (1: part of the level). */
export const parallax = (at: number, camera: number, factor: number): number => at * factor + camera * (1 - factor);
