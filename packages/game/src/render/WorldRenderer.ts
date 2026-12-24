import Phaser from 'phaser';
import type { CompiledMap } from '@wiz/sim';
import type { RenderView } from '../core/RenderView.js';
import type { CharacterDef } from './anim/characters.js';
import { DebugBodies } from './players/DebugBodies.js';
import { Nameplates } from './players/Nameplates.js';
import type { PlayerBodies } from './players/PlayerBodies.js';
import { SpriteBodies, createCharacterAnims } from './players/SpriteBodies.js';
import { ProjectileRenderer } from './world/ProjectileRenderer.js';
import { TerrainRenderer } from './world/TerrainRenderer.js';

/** 'sprites': character art (falls back to debug if it didn't load); 'debug': exact hitboxes as boxes. */
export type GraphicsMode = 'sprites' | 'debug';

/**
 * Draws the world from a RenderView by handing it to one renderer per kind
 * of thing: terrain, player bodies, projectiles, nameplates. Each can be
 * swapped (debug shapes or art) without touching the others. Holds Phaser
 * objects only, no game state.
 */
export class WorldRenderer {
  readonly mode: GraphicsMode;
  private readonly terrain: TerrainRenderer;
  private readonly bodies: PlayerBodies;
  private readonly projectiles: ProjectileRenderer;
  private readonly nameplates: Nameplates;
  private time = 0;

  constructor(scene: Phaser.Scene, map: CompiledMap, mode: GraphicsMode, character: CharacterDef) {
    this.terrain = new TerrainRenderer(scene, map);
    const anims = mode === 'sprites' ? createCharacterAnims(scene, character) : null;
    this.bodies = anims ? new SpriteBodies(scene, character, anims) : new DebugBodies(scene);
    this.mode = anims ? 'sprites' : 'debug';
    this.projectiles = new ProjectileRenderer(scene);
    this.nameplates = new Nameplates(scene);
  }

  update(view: RenderView, frameMs = 16): void {
    this.time += frameMs;
    this.terrain.update(view);
    this.bodies.update(view, this.time);
    this.projectiles.update(view, this.time);
    this.nameplates.update(view, this.bodies.height);
  }
}
