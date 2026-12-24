import type { RenderView } from '../../core/RenderView.js';

/** Draws a map's solids. Static ones are painted once; moving ones follow the view each frame. */
export interface Terrain {
  update(view: RenderView): void;
}
