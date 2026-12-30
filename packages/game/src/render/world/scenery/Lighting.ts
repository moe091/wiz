import Phaser from 'phaser';
import { lampBulb, type LampColor } from '@wiz/maps';
import type { RenderView } from '../../../core/RenderView.js';
import { findPits } from '../../deco/edges.js';
import { bakeLight, occluder, type Area, type Light, type Occluder } from '../../deco/light.js';
import type { DecoPalette } from '../../deco/palette.js';
import { mapBounds, solidPolygon, toPx } from '../../draw.js';
import { castLook, spellLook } from '../../spellLooks.js';
import type { LightLook } from './look.js';
import { glowTexture } from '../../textures.js';
import { hex, type SceneryContext, type Switchable, type Visible } from './Scenery.js';

/** World px per texel of the light map. Coarse on purpose: smoothing it makes shadow edges soft. */
const TEXEL = 8;
/** Darkness beyond the map, for when the camera is zoomed far out. */
const OUTSIDE = 8000;
/** How much of the level's colours (r, g, b) darkness takes away at 100%. */
const DARKNESS = [1.06, 0.98, 0.91] as const;
/** How strongly lamps colour what they shine on, at 100% brightness. */
const TINT = 0.36;
/** How tightly the colour hugs the lamp, at 0% and 100% softness: further out the level's own colours show. */
const FOCUS = { tight: 4, soft: 1 };
const LAMP = { radius: 440, strength: 1 };
const PIT = { radius: 500, strength: 0.8 };

/** Above the terrain and its trimmings, below players, spells and effects: those must never be hard to see. */
const DEPTH = { shade: 4, tint: 5, dynamic: 6 };
/** How long a spell's light lingers where it ended. */
const SPELL_FADE_MS = 340;
const PLAYER = { size: 300, alpha: 0.16 };

interface ColoredLight extends Light {
  readonly color: LampColor;
}

interface SpellLight {
  readonly image: Phaser.GameObjects.Image;
  readonly alpha: number;
  left: number;
}

/**
 * A dark level lit by its lamps. Light and shadow from the ground are worked
 * out once per change of settings into a small light map: one copy multiplies the level (dark where
 * no light reaches), one adds the lamps' colour. Spells and players carry
 * their own light. Moving platforms don't cast shadows.
 */
export class Lighting implements Switchable {
  private readonly shade: Phaser.Textures.CanvasTexture;
  private readonly tint: Phaser.Textures.CanvasTexture;
  private readonly statics: (Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle)[] = [];
  private readonly outside: Phaser.GameObjects.Rectangle[] = [];
  private readonly spells = new Map<string, SpellLight>();
  private readonly players = new Map<number, Phaser.GameObjects.Image>();
  private readonly area: Area;
  private readonly isSolid: Occluder;
  private readonly lamps: readonly ColoredLight[];
  private readonly pits: readonly ColoredLight[];
  private readonly palette: DecoPalette;
  private readonly scene: Phaser.Scene;
  private on = true;
  private withPits = true;
  /** The settings changed since the light map was made. */
  private stale = true;
  private lastMs = 0;

  constructor({ scene, map, materials, lamps }: SceneryContext, private look: LightLook) {
    this.scene = scene;
    this.palette = materials.palette;
    const a = (this.area = mapBounds(map));
    const ground = map.solids.filter((s) => !s.path && !s.oneWay).map(solidPolygon);
    this.isSolid = occluder(ground, a);
    this.lamps = lamps.map((l) => ({ ...lampBulb(l), ...LAMP, color: l.color ?? 'accent' }));
    this.pits = findPits(ground).map((p) => ({ x: (p.x0 + p.x1) / 2, y: p.floor - 8, ...PIT, color: 'accent' }));

    const layer = (key: string, blend: Phaser.BlendModes, depth: number): Phaser.Textures.CanvasTexture => {
      if (scene.textures.exists(key)) scene.textures.remove(key);
      const t = scene.textures.createCanvas(key, Math.ceil(a.w / TEXEL), Math.ceil(a.h / TEXEL))!;
      this.statics.push(scene.add.image(a.x, a.y, key).setOrigin(0).setScale(TEXEL).setBlendMode(blend).setDepth(depth));
      return t;
    };
    this.shade = layer('scenery-light-shade', Phaser.BlendModes.MULTIPLY, DEPTH.shade);
    this.tint = layer('scenery-light-tint', Phaser.BlendModes.ADD, DEPTH.tint);

    const w = Math.ceil(a.w / TEXEL) * TEXEL, h = Math.ceil(a.h / TEXEL) * TEXEL, o = OUTSIDE;
    for (const [x, y, rw, rh] of [
      [a.x - o, a.y - o, w + o * 2, o], [a.x - o, a.y + h, w + o * 2, o], [a.x - o, a.y, o, h], [a.x + w, a.y, o, h],
    ] as const) {
      const r = scene.add.rectangle(x, y, rw, rh, 0).setOrigin(0).setBlendMode(Phaser.BlendModes.MULTIPLY).setDepth(DEPTH.shade);
      this.outside.push(r);
      this.statics.push(r);
    }
  }

  /** @param pits whether light also comes out of the pits */
  configure(look: LightLook, pits: boolean): void {
    this.stale ||= pits !== this.withPits || (Object.keys(look) as (keyof LightLook)[]).some((k) => look[k] !== this.look[k]);
    this.look = look;
    this.withPits = pits;
  }

  setVisible(on: boolean): void {
    this.on = on;
    for (const o of this.statics) o.setVisible(on);
    if (!on) {
      for (const f of this.spells.values()) f.image.destroy();
      this.spells.clear();
      for (const i of this.players.values()) i.setVisible(false);
    }
  }

  update(view: RenderView, _visible: Visible, timeMs: number): void {
    const dt = timeMs - this.lastMs;
    this.lastMs = timeMs;
    if (!this.on) return;
    if (this.stale) this.bake(); // here, so dragging a slider bakes at most once a frame
    this.updateSpells(view, dt, timeMs);
    this.updatePlayers(view);
  }

  private bake(): void {
    this.stale = false;
    const { size, softness, darkness } = this.look, brightness = this.look.brightness / 100;
    const ambient = DARKNESS.map((c) => Math.max(0, 1 - (c * darkness) / 100));
    const focus = FOCUS.tight + ((FOCUS.soft - FOCUS.tight) * softness) / 100;
    const lights = (this.withPits ? [...this.lamps, ...this.pits] : this.lamps).map((l) => ({ ...l, radius: (l.radius * size) / 100 }));
    // One map per colour, added up.
    const maps = [...new Set(lights.map((l) => l.color))].map((color) => {
      const { red, green, blue } = Phaser.Display.Color.IntegerToColor(hex(this.palette.lamps[color].cast));
      return { rgb: [red, green, blue], values: bakeLight(lights.filter((l) => l.color === color), this.isSolid, this.area, TEXEL).values };
    });
    const { width: w, height: h } = this.shade;
    const shade = new ImageData(w, h), tint = new ImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      let all = 0;
      for (const { rgb, values } of maps) {
        all += values[i]!;
        const glow = TINT * brightness * Math.pow(Math.min(1, values[i]!), focus);
        for (let c = 0; c < 3; c++) tint.data[i * 4 + c]! += rgb[c]! * glow;
      }
      const v = 1 - Math.exp(-all * 1.6 * brightness); // overlapping lamps never blow out
      for (let c = 0; c < 3; c++) shade.data[i * 4 + c] = 255 * (ambient[c]! + (1 - ambient[c]!) * v);
      shade.data[i * 4 + 3] = tint.data[i * 4 + 3] = 255;
    }
    for (const [t, data] of [[this.shade, shade], [this.tint, tint]] as const) {
      t.getContext().putImageData(data, 0, 0);
      t.refresh();
    }
    const [r, g, b] = ambient.map((c) => Math.round(c * 255));
    for (const o of this.outside) o.setFillStyle(Phaser.Display.Color.GetColor(r!, g!, b!));
  }

  private glow(color: number, size: number): Phaser.GameObjects.Image {
    return this.scene.add.image(0, 0, glowTexture(this.scene)).setTint(color).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.dynamic).setDisplaySize(size, size);
  }

  /** Each spell in flight lights its surroundings, and leaves a short flash where it ends. */
  private updateSpells(view: RenderView, dt: number, timeMs: number): void {
    for (const f of this.spells.values()) f.left -= dt;
    for (const q of view.projectiles) {
      let f = this.spells.get(q.key);
      if (!f) {
        const charged = q.state.charged === 1, { color, size, alpha } = spellLook(q.state.spell, charged).light, { glow } = castLook(q.def, view.spells[q.state.spell], charged);
        this.spells.set(q.key, (f = { image: this.glow(color, size), alpha: alpha * glow, left: 0 }));
      }
      f.left = SPELL_FADE_MS;
      f.image.setPosition(q.x, q.y).setAlpha(f.alpha * (1 + 0.1 * Math.sin(timeMs / 45 + q.state.spawnTick)));
    }
    for (const [key, f] of this.spells) {
      if (f.left <= 0) {
        f.image.destroy();
        this.spells.delete(key);
      } else if (f.left < SPELL_FADE_MS) {
        f.image.setAlpha(f.alpha * 1.5 * (f.left / SPELL_FADE_MS));
      }
    }
  }

  private updatePlayers(view: RenderView): void {
    const w = toPx(view.playerConfig.width), h = toPx(view.playerConfig.height);
    for (const [id, image] of this.players) {
      if (view.players.has(id)) continue;
      image.destroy();
      this.players.delete(id);
    }
    for (const [id, p] of view.players) {
      let image = this.players.get(id);
      if (!image) this.players.set(id, (image = this.glow(hex(this.palette.glow), PLAYER.size).setAlpha(PLAYER.alpha)));
      image.setPosition(p.x + w / 2, p.y + h / 2).setVisible(p.state.respawnTicks === 0);
    }
  }
}
