import Phaser from 'phaser';
import type { ProjectilePose, RenderView } from '../../core/RenderView.js';
import { toPx } from '../draw.js';
import type { Fire } from '../Fire.js';
import { spellLook } from '../spellLooks.js';
import { crescentTexture, glowTexture } from '../textures.js';

/** Players are drawn at 10. */
const DEPTH = 12;
/** Drawn height next to the hitbox, and width next to that height. */
const TALL = 1.2, WIDE = 0.56;
/** The swing: how far around the caster it starts (radians), how far out it is (px), how big next to the slash. */
const SWING = { from: 2.3, radius: 17, scale: 0.72 };
/** What it leaves behind: one image per so many px or radians, for so long (ms). */
const SMEAR = { px: 9, radians: 0.28, ms: 130, alpha: 0.32 };
/** Ticks before its end when it begins to fade. */
const FADE = 3;

/** A crescent: a wide glow under a bright blade. */
interface Blade {
  readonly glow: Phaser.GameObjects.Image;
  readonly core: Phaser.GameObjects.Image;
}

interface Slash {
  readonly blade: Blade;
  spell: number;
  x: number;
  y: number;
  angle: number;
  /** Since the last image left behind (px, or radians in a swing). */
  moved: number;
  hits: number;
  seen: boolean;
}

/**
 * Slashes: a blade of light that swings around its caster while the spell is
 * wound up (RenderView.windUps), then flies off ahead of them. All read from
 * state: it flares up when it goes through somebody (hits). For when it
 * destroys a projectile, see players/Parries.ts.
 */
export class SlashRenderer {
  /** Those that fly by projectile key, those being swung by caster. */
  private readonly flying = new Map<string, Slash>();
  private readonly swung = new Map<number, Slash>();

  constructor(private readonly scene: Phaser.Scene, private readonly fire: Fire) {}

  update(view: RenderView): void {
    for (const s of [...this.flying.values(), ...this.swung.values()]) s.seen = false;
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const { owner, spell, aim, progress } of view.windUps) {
      const caster = view.players.get(owner), def = view.spells[spell];
      if (!caster || !def || spellLook(spell).shape !== 'slash') continue;
      const down = Math.cos(aim) >= 0 ? -1 : 1; // from above, over the shoulder
      const eased = progress * progress * (3 - 2 * progress), angle = aim + down * SWING.from * (1 - eased);
      this.swing(owner, spell, caster.x + w / 2 + Math.cos(angle) * SWING.radius, caster.y + h / 3 + Math.sin(angle) * SWING.radius, angle, toPx(def.size) * TALL * SWING.scale, 0.35 + 0.65 * progress);
    }
    for (const q of view.projectiles) if (spellLook(q.state.spell).shape === 'slash') this.fly(q, view);
    for (const [key, s] of this.flying) if (!s.seen) this.end(this.flying, key, s, true);
    for (const [key, s] of this.swung) if (!s.seen) this.end(this.swung, key, s, false);
  }

  private swing(owner: number, spell: number, x: number, y: number, angle: number, height: number, alpha: number): void {
    let s = this.swung.get(owner);
    if (!s) this.swung.set(owner, (s = this.create(spell, x, y, angle)));
    s.moved += Math.abs(angle - s.angle);
    this.place(s, x, y, angle, height, alpha);
    if (s.moved >= SMEAR.radians) this.smear(s, height, alpha);
  }

  private fly(q: ProjectilePose, view: RenderView): void {
    const { state } = q, angle = Math.atan2(state.vy, state.vx), age = state.age, life = q.def?.lifetimeTicks ?? 1;
    // The front of the blade is the front of what hits.
    const x = q.x + Math.cos(angle) * q.size * 0.18, y = q.y + Math.sin(angle) * q.size * 0.18, height = q.size * TALL * (0.85 + 0.15 * Math.min(1, age / 4));
    let s = this.flying.get(q.key);
    if (!s) this.flying.set(q.key, (s = this.create(state.spell, x, y, angle)));
    s.moved += Math.hypot(x - s.x, y - s.y);
    const alpha = Math.min(1, (life - age + 1) / FADE);
    this.place(s, x, y, angle, height, alpha);
    if (s.moved >= SMEAR.px) this.smear(s, height, alpha);

    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const id of state.hits.slice(s.hits)) {
      const p = view.players.get(id);
      if (p) this.flare(s.spell, p.x + w / 2, p.y + h / 2, 64, 9);
    }
    s.hits = state.hits.length;
  }

  private create(spell: number, x: number, y: number, angle: number): Slash {
    const { core, glow } = spellLook(spell);
    return { blade: { glow: this.crescent(glow, 0), core: this.crescent(core, 1) }, spell, x, y, angle, moved: 0, hits: 0, seen: true };
  }

  private crescent(tint: number, above: number): Phaser.GameObjects.Image {
    return this.scene.add.image(0, 0, crescentTexture(this.scene)).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH + above * 0.1);
  }

  private place(s: Slash, x: number, y: number, angle: number, height: number, alpha: number): void {
    s.blade.glow.setPosition(x, y).setRotation(angle).setDisplaySize(height * WIDE * 1.35, height * 1.18).setAlpha(alpha * 0.85);
    s.blade.core.setPosition(x, y).setRotation(angle).setDisplaySize(height * WIDE, height).setAlpha(alpha);
    Object.assign(s, { x, y, angle, seen: true });
  }

  /** Leaves an image behind, which fades. */
  private smear(s: Slash, height: number, alpha: number): void {
    s.moved = 0;
    const image = this.crescent(spellLook(s.spell).glow, -1).setPosition(s.x, s.y).setRotation(s.angle).setDisplaySize(height * WIDE, height).setAlpha(alpha * SMEAR.alpha);
    this.scene.tweens.add({ targets: image, alpha: 0, scaleX: image.scaleX * 0.6, duration: SMEAR.ms, onComplete: () => image.destroy() });
    this.fire.sparks(s.spell, s.x, s.y, 1, height * 0.4);
  }

  /** A flash with sparks, where it meets something. */
  private flare(spell: number, x: number, y: number, size: number, embers: number): void {
    const image = this.scene.add.image(x, y, glowTexture(this.scene)).setTint(spellLook(spell).glow).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH + 1).setDisplaySize(size, size);
    this.scene.tweens.add({ targets: image, alpha: 0, scaleX: image.scaleX * 1.5, scaleY: image.scaleY * 1.5, duration: 160, ease: 'Quad.easeOut', onComplete: () => image.destroy() });
    this.fire.burst(spell, x, y, size * 0.6, 4, embers);
  }

  private end<K>(from: Map<K, Slash>, key: K, s: Slash, sparks: boolean): void {
    if (sparks) this.fire.sparks(s.spell, s.x, s.y, 6, 22);
    s.blade.glow.destroy();
    s.blade.core.destroy();
    from.delete(key);
  }
}
