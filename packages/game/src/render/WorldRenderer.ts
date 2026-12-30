import Phaser from 'phaser';
import type { MapEntry } from '@wiz/maps';
import type { CompiledMap, SimEvent } from '@wiz/sim';
import type { RenderView } from '../core/RenderView.js';
import type { CharacterDef } from './anim/characters.js';
import type { Fire } from './Fire.js';
import { ChargeAuras } from './players/ChargeAuras.js';
import { Chills } from './players/Chills.js';
import { DashTrails } from './players/DashTrails.js';
import { DebugBodies } from './players/DebugBodies.js';
import { Nameplates } from './players/Nameplates.js';
import type { PlayerBodies } from './players/PlayerBodies.js';
import { RageAuras } from './players/RageAuras.js';
import { Shields } from './players/Shields.js';
import { Slams } from './players/Slams.js';
import { SpeedTrails } from './players/SpeedTrails.js';
import { SpriteBodies, createCharacterAnims } from './players/SpriteBodies.js';
import { DebugTerrain } from './world/DebugTerrain.js';
import { ProjectileRenderer } from './world/ProjectileRenderer.js';
import { BeamRenderer } from './world/BeamRenderer.js';
import { ConeRenderer } from './world/ConeRenderer.js';
import { SlashRenderer } from './world/SlashRenderer.js';
import { Parries } from './players/Parries.js';
import { Staggers } from './players/Staggers.js';
import { StrokeRenderer } from './world/StrokeRenderer.js';
import { ShrineZone } from './world/ShrineZone.js';
import type { LevelLook } from './world/scenery/look.js';
import type { Terrain } from './world/Terrain.js';
import { THEMES, type LevelArt } from './world/themes/index.js';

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
  private readonly dashTrails: DashTrails;
  private readonly chills: Chills;
  private readonly rage: RageAuras;
  private readonly speed: SpeedTrails;
  private readonly slams: Slams;
  private readonly shields: Shields;
  private readonly projectiles: ProjectileRenderer;
  private readonly slashes: SlashRenderer;
  private readonly staggers: Staggers;
  private readonly parries: Parries;
  private readonly charges: ChargeAuras;
  private readonly strokes: StrokeRenderer;
  private readonly cones: ConeRenderer;
  private readonly beams: BeamRenderer;
  private readonly nameplates: Nameplates;
  private readonly shrine: ShrineZone;
  /** The level in its theme; null in debug mode. */
  private readonly art: LevelArt | null;
  private time = 0;

  /** @param map the level's collision shapes, compiled from `level.def` */
  constructor(scene: Phaser.Scene, map: CompiledMap, level: MapEntry, mode: GraphicsMode, character: CharacterDef, fire: Fire) {
    if (mode === 'sprites') {
      const theme = THEMES[level.theme];
      scene.cameras.main.setBackgroundColor(theme.background);
      this.art = theme.build({ scene, map, lamps: level.lamps });
      this.terrain = this.art.terrain;
    } else {
      this.art = null;
      this.terrain = new DebugTerrain(scene, map);
    }
    const anims = mode === 'sprites' ? createCharacterAnims(scene, character) : null;
    this.bodies = anims ? new SpriteBodies(scene, character, anims) : new DebugBodies(scene);
    this.mode = anims ? 'sprites' : 'debug';
    this.dashTrails = new DashTrails(scene, this.bodies);
    this.chills = new Chills(scene, fire);
    this.rage = new RageAuras(scene);
    this.speed = new SpeedTrails(scene);
    this.slams = new Slams(scene);
    this.shields = new Shields(scene);
    this.projectiles = new ProjectileRenderer(scene, fire);
    this.slashes = new SlashRenderer(scene, fire);
    this.staggers = new Staggers(scene);
    this.parries = new Parries(scene);
    this.charges = new ChargeAuras(scene);
    this.strokes = new StrokeRenderer(scene, fire);
    this.cones = new ConeRenderer(scene, fire);
    this.beams = new BeamRenderer(scene, fire);
    this.nameplates = new Nameplates(scene);
    this.shrine = new ShrineZone(scene);
  }

  update(view: RenderView, frameMs = 16, events: readonly SimEvent[] = []): void {
    this.time += frameMs;
    this.terrain.update(view);
    this.bodies.update(view, this.time);
    this.dashTrails.update(view, frameMs, this.time);
    this.chills.update(view, frameMs, this.time);
    this.rage.update(view, frameMs, this.time);
    this.speed.update(view, frameMs);
    this.slams.update(view, frameMs, this.time);
    this.shields.update(view, this.time);
    this.projectiles.update(view, this.time, events);
    this.slashes.update(view);
    this.staggers.update(view, this.time);
    this.parries.update(view, frameMs, events);
    this.charges.update(view, frameMs, this.time);
    this.strokes.update(view, frameMs, this.time);
    this.cones.update(view, frameMs, this.time);
    this.beams.update(view, frameMs, this.time);
    this.nameplates.update(view, this.bodies.height);
    this.shrine.update(view, frameMs, events);
  }

  setLook(look: LevelLook): void {
    this.art?.setLook(look);
  }

  /** Decoration that follows the screen: call once the camera is in place for this frame. */
  updateScenery(view: RenderView, cam: Phaser.Cameras.Scene2D.Camera): void {
    const visible = { x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2, w: cam.width / cam.zoom, h: cam.height / cam.zoom };
    for (const s of this.art?.scenery ?? []) s.update(view, visible, this.time);
  }
}
