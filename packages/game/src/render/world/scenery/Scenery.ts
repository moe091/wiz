import type Phaser from 'phaser';
import type { MapLamp } from '@wiz/maps';
import type { CompiledMap } from '@wiz/sim';
import type { RenderView } from '../../../core/RenderView.js';
import type { Materials } from '../../deco/materials.js';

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

export const hex = (css: string): number => Number.parseInt(css.slice(1), 16);

/** Where something at `at` is drawn when it scrolls at `factor` of the level's speed (1: part of the level). */
export const parallax = (at: number, camera: number, factor: number): number => at * factor + camera * (1 - factor);
