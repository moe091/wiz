import Phaser from 'phaser';
import type { MapEntry } from '@wiz/maps';
import type { FrameResult, GameLoop } from '../core/GameLoop.js';
import type { Session } from '../core/Session.js';
import { CameraController } from './CameraController.js';
import { css, mapBounds, toPx, vivid } from './draw.js';
import { playerColor } from './players/PlayerBodies.js';
import { EffectsRenderer } from './EffectsRenderer.js';
import { Fire } from './Fire.js';
import type { CharacterDef } from './anim/characters.js';
import { loadCharacter } from './players/SpriteBodies.js';
import type { LevelLook } from './world/scenery/look.js';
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

export interface GameSceneOptions {
  readonly loop: GameLoop;
  /** The level the loop's session is playing. */
  readonly level: MapEntry;
  /** Art for the players. */
  readonly character: CharacterDef;
  readonly graphics: GraphicsMode;
  readonly layers?: readonly SceneLayer[];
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
  /** Overrides the theme's own look. */
  private look: LevelLook | null = null;
  readonly loop: GameLoop;
  private readonly layers: readonly SceneLayer[];

  constructor(private readonly opts: GameSceneOptions) {
    super('game');
    this.loop = opts.loop;
    this.layers = opts.layers ?? [];
  }

  preload(): void {
    if (this.opts.graphics === 'sprites') loadCharacter(this, this.opts.character);
  }

  create(): void {
    const map = this.loop.session.map, { level, graphics, character } = this.opts;
    const fire = new Fire(this);
    this.world = new WorldRenderer(this, map, level, graphics, character, fire);
    if (this.look) this.world.setLook(this.look);
    this.camera = new CameraController(this.cameras.main, mapBounds(map));
    this.effects = new EffectsRenderer(this, fire);
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => this.camera.zoomBy(dy > 0 ? 0.9 : 1.1));
    for (const l of this.layers) l.create(this);
    // Removing the scene (a new round, or the end of the game) only emits DESTROY.
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.layers.forEach((l) => l.destroy?.()));
  }

  /** Plays another session on the same level. The level's art stays, which takes far longer to build than a frame. */
  setSession(session: Session): void {
    this.loop.session = session;
    this.loop.stepper.reset();
    this.lastView = null;
    (this.camera as CameraController | undefined)?.snap(); // not there yet: create() starts with a fresh one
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

  /** Each local player's dash cooldown (ticks) and colour, for the ability bar. */
  dashCooldowns(): { left: number; total: number; color: string }[] {
    const v = this.lastView;
    return (v?.localPlayerIds ?? []).flatMap((id) => {
      const p = v!.players.get(id)?.state;
      return p ? [{ left: p.dashCooldown, total: v!.playerConfig.dashCooldownTicks, color: css(vivid(playerColor(id))) }] : [];
    });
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
