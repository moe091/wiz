import Phaser from 'phaser';
import type { MapLamp } from '@wiz/maps';
import type { CompiledMap } from '@wiz/sim';
import type { RenderView } from '../core/RenderView.js';
import type { CharacterDef } from './anim/characters.js';
import { DebugBodies } from './players/DebugBodies.js';
import { Nameplates } from './players/Nameplates.js';
import type { PlayerBodies } from './players/PlayerBodies.js';
import { SpriteBodies, createCharacterAnims } from './players/SpriteBodies.js';
import { createMaterials } from './deco/materials.js';
import { EMERALD } from './deco/palette.js';
import { DebugTerrain } from './world/DebugTerrain.js';
import { DecoTerrain } from './world/DecoTerrain.js';
import { ProjectileRenderer } from './world/ProjectileRenderer.js';
import { Dust } from './world/scenery/Dust.js';
import { Hall } from './world/scenery/Hall.js';
import { Lamps } from './world/scenery/Lamps.js';
import { Lighting } from './world/scenery/Lighting.js';
import { DEFAULT_LOOK, type LevelLook } from './world/scenery/look.js';
import { PatternWall } from './world/scenery/PatternWall.js';
import { PitLight } from './world/scenery/PitLight.js';
import { RailCaps } from './world/scenery/RailCaps.js';
import type { Scenery, SceneryContext } from './world/scenery/Scenery.js';
import type { Terrain } from './world/Terrain.js';

/** 'sprites': level and character art (hitbox players if the atlas didn't load); 'debug': exact collision shapes. */
export type GraphicsMode = 'sprites' | 'debug';

/**
 * Draws the world from a RenderView by handing it to one renderer per kind
 * of thing: terrain, player bodies, projectiles, nameplates. Each can be
 * swapped (debug shapes or art) without touching the others. Holds Phaser
 * objects only, no game state.
 */
export class WorldRenderer {
  readonly mode: GraphicsMode;
  private readonly terrain: Terrain;
  private readonly bodies: PlayerBodies;
  private readonly projectiles: ProjectileRenderer;
  private readonly nameplates: Nameplates;
  /** Decoration around the terrain; none in debug mode. */
  private readonly scenery: readonly Scenery[] = [];
  private readonly applyLook: (look: LevelLook) => void = () => undefined;
  private time = 0;

  constructor(scene: Phaser.Scene, map: CompiledMap, mode: GraphicsMode, character: CharacterDef, lamps: readonly MapLamp[] = []) {
    if (mode === 'sprites') {
      const materials = createMaterials(EMERALD);
      this.terrain = new DecoTerrain(scene, map, materials);
      scene.cameras.main.setBackgroundColor(EMERALD.void);
      const ctx: SceneryContext = { scene, map, materials, lamps };
      const hall = new Hall(ctx), wall = new PatternWall(ctx), pitLight = new PitLight(ctx);
      const lampPosts = new Lamps(ctx), lighting = new Lighting(ctx), dust = new Dust(ctx);
      this.scenery = [hall, wall, pitLight, lampPosts, lighting, dust, new RailCaps(ctx)];
      this.applyLook = (look) => {
        hall.setVisible(look.hall, look.purple);
        wall.setVisible(!look.hall, look.purple);
        pitLight.setVisible(look.pitLight);
        lampPosts.setVisible(look.lamps);
        lighting.configure(look.light, look.pitLight);
        lighting.setVisible(look.lamps);
        dust.setColor(look.dust);
      };
      this.setLook(DEFAULT_LOOK);
    } else {
      this.terrain = new DebugTerrain(scene, map);
    }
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

  setLook(look: LevelLook): void {
    this.applyLook(look);
  }

  /** Decoration that follows the screen: call once the camera is in place for this frame. */
  updateScenery(view: RenderView, cam: Phaser.Cameras.Scene2D.Camera): void {
    const visible = { x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2, w: cam.width / cam.zoom, h: cam.height / cam.zoom };
    for (const s of this.scenery) s.update(view, visible, this.time);
  }
}
