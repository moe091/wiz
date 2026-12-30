import Phaser from 'phaser';
import type { MapEntry } from '@wiz/maps';
import { Button, SPELL_SLOTS, TICK_RATE, isCharged } from '@wiz/sim';
import type { FrameResult, GameLoop } from '../core/GameLoop.js';
import type { RenderView } from '../core/RenderView.js';
import type { Session } from '../core/Session.js';
import { CameraController } from './CameraController.js';
import { edgePoint } from './viewport.js';
import { css, mapBounds, toPx, vivid } from './draw.js';
import { playerColor } from './players/PlayerBodies.js';
import { EffectsRenderer } from './EffectsRenderer.js';
import { Fire } from './Fire.js';
import type { CharacterDef } from './anim/characters.js';
import { spellLook, type SpellLook } from './spellLooks.js';
import { loadCharacter } from './players/SpriteBodies.js';
import type { LevelLook } from './world/scenery/look.js';
import { WorldRenderer, type GraphicsMode } from './WorldRenderer.js';

/** The movement ability or a spell slot of a local player (ticks). */
export interface AbilityState {
  /** Which local player, 0 first. */
  readonly local: number;
  /** The sim button that uses it. */
  readonly button: number;
  /** Null: nothing in this slot. */
  readonly icon: 'dash' | SpellLook['icon'] | null;
  readonly left: number;
  readonly total: number;
  /** What is left in whole seconds, rounded up. */
  readonly seconds: number;
  /** CSS colour. */
  readonly color: string;
}

/** What comes back sooner than this counts as always ready: watching it flicker tells nobody anything. */
const QUICK = TICK_RATE;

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
  private lastView: RenderView | null = null;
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
    this.world.update(frame.view, delta, frame.events);
    this.effects.update(frame.view, frame.events);
    this.camera.update(frame.view, delta);
    this.world.updateScenery(frame.view, this.cameras.main);
    for (const l of this.layers) l.update(frame, delta);
  }

  /** What was last drawn, or null before the first frame. */
  get view(): RenderView | null {
    return this.lastView;
  }

  /** What the local players can use, for the ability bar: the movement ability first, then every spell slot. */
  abilities(): AbilityState[] {
    const v = this.lastView;
    return (v?.localPlayerIds ?? []).flatMap((id, local): AbilityState[] => {
      const p = v!.players.get(id)?.state;
      if (!p) return [];
      const cooling = (ticks: number, total: number) => {
        const left = total < QUICK ? 0 : ticks;
        return { left, total, seconds: Math.ceil(left / TICK_RATE) };
      };
      return [
        { local, button: Button.Dash, icon: 'dash', color: css(vivid(playerColor(p))), ...cooling(p.dashCooldown, v!.statsOf(p).dashCooldownTicks) },
        ...SPELL_SLOTS.map((s): AbilityState => {
          const def = v!.spellOf(p, p[s.spell]), look = spellLook(p[s.spell], def !== undefined && isCharged(p, def));
          return { local, button: s.button, icon: def ? look.icon : null, color: css(look.glow), ...cooling(p[s.cooldown], def?.cooldownTicks ?? 0) };
        }),
      ];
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

  /**
   * Where on the page (client pixels) to point a player to the shrine: at the
   * edge of the view, and at which angle. Null when they are in it or can see
   * the middle of it.
   */
  shrinePointer(playerId: number): { x: number; y: number; angle: number } | null {
    const v = this.lastView, pose = v?.players.get(playerId);
    if (!v?.shrine || !pose) return null;
    const { area } = v.shrine, cam = this.cameras.main, bounds = this.game.canvas.getBoundingClientRect(), scale = bounds.width / this.scale.width;
    const px = pose.x + toPx(v.playerConfig.width) / 2, py = pose.y + toPx(v.playerConfig.height) / 2;
    if (px >= area.x && px < area.x + area.w && py >= area.y && py < area.y + area.h) return null;
    const at = edgePoint((area.x + area.w / 2 - cam.midPoint.x) * cam.zoom, (area.y + area.h / 2 - cam.midPoint.y) * cam.zoom, cam.width, cam.height);
    return at && { x: bounds.left + (cam.x + at.x) * scale, y: bounds.top + (cam.y + at.y) * scale, angle: at.angle };
  }

  /** The world position (px) under a point on the page (client pixels). Null before the first frame. */
  toWorld(clientX: number, clientY: number): { x: number; y: number } | null {
    if (!this.lastView) return null;
    const cam = this.cameras.main, bounds = this.game.canvas.getBoundingClientRect(), scale = this.scale.width / bounds.width;
    return {
      x: cam.worldView.x + ((clientX - bounds.left) * scale - cam.x) / cam.zoom,
      y: cam.worldView.y + ((clientY - bounds.top) * scale - cam.y) / cam.zoom,
    };
  }
}
