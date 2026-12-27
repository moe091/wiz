import Phaser from 'phaser';
import { NO_SIDE } from '@wiz/sim';
import type { RenderView } from '../../core/RenderView.js';
import type { CharacterDef } from '../anim/characters.js';
import { PLAYER_ANIMS, pickPlayerLook, type PlayerAnim } from '../anim/playerAnim.js';
import { toPx } from '../draw.js';
import { CHILL_COLOR, chill, isDead, playerColor, spawnBlink, type PlayerBodies } from './PlayerBodies.js';

/** How long a player flashes white after losing health (ms). */
const HIT_FLASH_MS = 90;

const assetUrl = (path: string): string => `${import.meta.env.BASE_URL}assets/${path}`;

/** Queues a character's atlas on the scene's loader (call from preload). */
export function loadCharacter(scene: Phaser.Scene, def: CharacterDef): void {
  if (!scene.textures.exists(def.key)) scene.load.atlas(def.key, assetUrl(`${def.atlas}.png`), assetUrl(`${def.atlas}.json`));
}

/**
 * Registers the character's clips as Phaser animations ("<key>:<anim>").
 * Returns the animation key for each clip that exists in the atlas, or null
 * if the atlas didn't load or has no idle (then draw debug bodies instead).
 */
export function createCharacterAnims(scene: Phaser.Scene, def: CharacterDef): Map<PlayerAnim, string> | null {
  if (!scene.textures.exists(def.key)) {
    console.warn(`[render] no atlas for "${def.key}" (run npm run art?); drawing debug bodies`);
    return null;
  }
  const texture = scene.textures.get(def.key);
  const names = texture.getFrameNames();
  const keys = new Map<PlayerAnim, string>();
  for (const anim of PLAYER_ANIMS) {
    const clip = def.clips[anim];
    if (!clip) continue;
    const available = names.filter((n) => n.startsWith(`${clip.from}/`)).length;
    const indices = clip.frames ?? Array.from({ length: available }, (_, i) => i);
    const frames = indices.map((i) => `${clip.from}/${i}`);
    const missing = frames.filter((f) => !texture.has(f));
    if (frames.length === 0 || missing.length > 0) {
      console.warn(`[render] ${def.key}.${anim}: missing frames ${missing.join(', ') || `"${clip.from}/*"`}`);
      continue;
    }
    const key = `${def.key}:${anim}`;
    if (!scene.anims.exists(key)) {
      scene.anims.create({
        key,
        frames: frames.map((frame) => ({ key: def.key, frame })),
        frameRate: clip.fps,
        repeat: clip.loop ? -1 : 0,
      });
    }
    keys.set(anim, key);
  }
  return keys.has('idle') ? keys : null;
}

interface Body {
  readonly sprite: Phaser.GameObjects.Sprite;
  hp: number;
  flashUntil: number;
}

/**
 * Players as animated sprites from a character atlas. Which animation plays
 * comes from pickPlayerLook (state only); the sprite's feet sit on the bottom
 * centre of the hitbox. Each player is tinted with its colour.
 */
export class SpriteBodies implements PlayerBodies {
  private readonly bodies = new Map<number, Body>();
  readonly height: number;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly def: CharacterDef,
    private readonly anims: ReadonlyMap<PlayerAnim, string>,
  ) {
    this.height = def.height;
  }

  update(view: RenderView, timeMs: number): void {
    const cfg = view.playerConfig;
    const w = toPx(cfg.width), h = toPx(cfg.height);
    for (const [id, pose] of view.players) {
      const p = pose.state;
      const body = this.bodies.get(id) ?? this.add(id, p.hp);
      const { sprite } = body;
      if (isDead(p)) {
        sprite.setVisible(false);
        body.hp = p.hp;
        continue;
      }

      const look = pickPlayerLook(p, view.statsOf(p), view.spells);
      const key = look.anims.map((a) => this.anims.get(a)).find((k) => k !== undefined) ?? this.anims.get('idle')!;
      if (sprite.anims.currentAnim?.key !== key) sprite.play(key);
      sprite.anims.timeScale = look.speed;

      sprite.setVisible(true).setPosition(pose.x + w / 2, pose.y + h).setFlipX(look.facing !== this.def.facing);
      sprite.setAlpha(spawnBlink(p, timeMs));

      if (p.hp < body.hp) body.flashUntil = timeMs + HIT_FLASH_MS;
      body.hp = p.hp;
      if (timeMs < body.flashUntil) sprite.setTintMode(Phaser.TintModes.FILL).setTint(0xffffff);
      else sprite.setTintMode(Phaser.TintModes.MULTIPLY).setTint(mix(mix(playerColor(p), 0xffffff, p.side === NO_SIDE ? 0.35 : 0.1), CHILL_COLOR, 0.85 * chill(p)));
    }
    for (const [id, body] of this.bodies) {
      if (!view.players.has(id)) {
        body.sprite.destroy();
        this.bodies.delete(id);
      }
    }
  }

  copy(id: number): Phaser.GameObjects.Image | null {
    const s = this.bodies.get(id)?.sprite;
    if (!s?.visible) return null;
    return this.scene.add.image(s.x, s.y, s.texture.key, s.frame.name).setOrigin(s.originX, s.originY).setScale(s.scaleX, s.scaleY).setFlipX(s.flipX);
  }

  private add(id: number, hp: number): Body {
    const d = this.def;
    const sprite = this.scene.add.sprite(0, 0, d.key, `${d.clips.idle.from}/0`).setDepth(10).setScale(d.scale);
    // Origin is relative to the untrimmed frame, so the feet line up whatever the trim.
    const frame = sprite.frame;
    sprite.setOrigin(d.feet.x / frame.realWidth, d.feet.y / frame.realHeight);
    const body = { sprite, hp, flashUntil: 0 };
    this.bodies.set(id, body);
    return body;
  }
}

/** The colour a fraction `t` (0..1) of the way from `a` to `b`. */
function mix(a: number, b: number, t: number): number {
  const channel = (shift: number): number => {
    const from = (a >> shift) & 255, to = (b >> shift) & 255;
    return Math.round(from + (to - from) * t) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}
