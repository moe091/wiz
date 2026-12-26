import Phaser from 'phaser';
import type { RenderView } from '../../../core/RenderView.js';
import type { Ctx } from '../../deco/materials.js';
import type { DecoPalette } from '../../deco/palette.js';
import { mapBounds, toPx } from '../../draw.js';
import { texture } from '../../textures.js';
import { parallax, type SceneryContext, type Switchable, type Visible } from './Scenery.js';

/** One bay of the hall, in world px; painted at half size, which also softens it. */
const BAY = { w: 1200, h: 2000, spring: 900, pillar: 80 };
const RES = 0.5;
const SCROLL = 0.25;
const MARGIN = 6000;

/** The sunburst in each arch: rays from the hub out to the rim, every second one lit. */
const FAN = { rays: 18, hub: 80, rim: 385 };
/** Every how many arches has stained glass. */
const GLASS_EVERY = 2;

/**
 * Background: a dim hall of very large arches, each with a sunburst,
 * repeating sideways. Optionally some sunbursts are purple stained glass.
 */
export class Hall implements Switchable {
  private readonly tile: Phaser.GameObjects.TileSprite;
  private readonly glass: Phaser.GameObjects.TileSprite;
  private readonly x: number;
  private readonly y: number;

  constructor(ctx: SceneryContext) {
    const { scene, map, materials: { palette } } = ctx;
    const key = texture(scene, 'scenery-hall', BAY.w * RES, BAY.h * RES, (c) => {
      c.scale(RES, RES);
      paintBay(c, palette);
    });
    const glass = texture(scene, 'scenery-glass', BAY.w * GLASS_EVERY * RES, BAY.h * RES, (c) => {
      c.scale(RES, RES);
      paintGlass(c, palette);
    });
    const b = mapBounds(map);
    this.x = b.x + b.w / 2;
    // The sunbursts rise from just above the ground where players start.
    this.y = toPx(map.spawns[0]!.y) - 30;
    const layer = (tile: string, depth: number): Phaser.GameObjects.TileSprite =>
      scene.add.tileSprite(0, 0, b.w + MARGIN * 2, BAY.h, tile)
        .setOrigin(0.5, BAY.spring / BAY.h)
        .setTileScale(1 / RES)
        .setDepth(depth);
    this.tile = layer(key, -18);
    this.glass = layer(glass, -17);
  }

  setVisible(on: boolean, stainedGlass = true): void {
    this.tile.setVisible(on);
    this.glass.setVisible(on && stainedGlass);
  }

  update(_view: RenderView, v: Visible): void {
    const x = parallax(this.x, v.x, SCROLL), y = parallax(this.y, v.y, SCROLL);
    this.tile.setPosition(x, y);
    this.glass.setPosition(x, y);
  }
}

function paintBay(c: Ctx, p: DecoPalette): void {
  const cx = BAY.w / 2, { h, spring, pillar } = BAY;
  const arch = (r: number): void => {
    c.beginPath();
    c.moveTo(cx - r, h);
    c.lineTo(cx - r, spring);
    c.arc(cx, spring, r, Math.PI, 0);
    c.lineTo(cx + r, h);
  };
  // Wall, then the lighter opening.
  c.fillStyle = p.shade;
  c.fillRect(0, 0, BAY.w, h);
  arch(cx - pillar);
  const opening = c.createLinearGradient(0, spring - cx, 0, spring + 500);
  opening.addColorStop(0, '#08231b');
  opening.addColorStop(1, p.void);
  c.fillStyle = opening;
  c.fill();

  // Sunburst: alternate rays, fading outwards.
  const { rays, rim: R, hub } = FAN;
  const fade = c.createRadialGradient(cx, spring, hub, cx, spring, R);
  fade.addColorStop(0, p.mid);
  fade.addColorStop(1, p.dark);
  c.fillStyle = fade;
  c.globalAlpha = 0.5;
  for (let i = 0; i < rays; i += 2) {
    c.beginPath();
    c.moveTo(cx, spring);
    c.arc(cx, spring, R, Math.PI + ((i + 0.5) / rays) * Math.PI, Math.PI + ((i + 1.5) / rays) * Math.PI);
    c.fill();
  }

  c.globalAlpha = 1;
  c.fillStyle = p.shade;
  c.beginPath();
  c.arc(cx, spring, hub, Math.PI, 0);
  c.fill();

  c.strokeStyle = p.gold;
  const line = (width: number, alpha: number): void => {
    c.lineWidth = width;
    c.globalAlpha = alpha;
    c.stroke();
  };
  arch(cx - pillar);
  line(8, 0.34);
  arch(cx - pillar - 22);
  line(3, 0.24);
  for (const [r, width, alpha] of [[R, 4, 0.26], [hub, 5, 0.32]] as const) {
    c.beginPath();
    c.arc(cx, spring, r, Math.PI, 0);
    line(width, alpha);
  }
  // The ledge the sunburst rises from.
  c.beginPath();
  c.moveTo(cx - R, spring);
  c.lineTo(cx + R, spring);
  line(4, 0.26);
  // Two lines along the wall above the arches.
  for (const [y, width] of [[290, 6], [310, 3]] as const) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(BAY.w, y);
    line(width, 0.24);
  }
  c.globalAlpha = 1;

  // Dissolve into the void above and below, since the hall only repeats sideways.
  c.globalCompositeOperation = 'destination-in';
  const ends = c.createLinearGradient(0, 0, 0, h);
  ends.addColorStop(0, 'rgba(0,0,0,0)');
  ends.addColorStop(0.18, 'rgba(0,0,0,1)');
  ends.addColorStop(0.7, 'rgba(0,0,0,1)');
  ends.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = ends;
  c.fillRect(0, 0, BAY.w, h);
  c.globalCompositeOperation = 'source-over';
}

/** Purple panes over the lit rays of one arch, held in thin gold leading and brightest near the hub. */
function paintGlass(c: Ctx, p: DecoPalette): void {
  const cx = BAY.w / 2, y = BAY.spring, { rays, hub, rim } = FAN;
  const tones = [p.accent, p.accentDark, '#6a2fa8', '#4b2596'];
  const rings = [hub, 175, 285, rim];
  const angle = (ray: number): number => Math.PI + (ray / rays) * Math.PI;
  const pane = (r0: number, r1: number, a0: number, a1: number): void => {
    c.beginPath();
    c.arc(cx, y, r1, a0, a1);
    c.arc(cx, y, r0, a1, a0, true);
    c.closePath();
  };
  for (let i = 0; i < rays; i += 2) {
    for (let k = 0; k < rings.length - 1; k++) {
      pane(rings[k]!, rings[k + 1]!, angle(i + 0.5), angle(i + 1.5));
      c.globalAlpha = 0.46 - k * 0.08;
      c.fillStyle = tones[(i / 2 + k) % tones.length]!;
      c.fill();
      c.globalAlpha = 0.3;
      c.strokeStyle = p.gold;
      c.lineWidth = 2.5;
      c.stroke();
    }
  }
  // Light coming through, strongest at the middle.
  c.globalCompositeOperation = 'source-atop';
  const light = c.createRadialGradient(cx, y, hub * 0.8, cx, y, rim);
  light.addColorStop(0, 'rgba(220,188,255,0.22)');
  light.addColorStop(0.6, 'rgba(220,188,255,0.06)');
  light.addColorStop(1, 'rgba(220,188,255,0)');
  c.globalAlpha = 1;
  c.fillStyle = light;
  c.fillRect(0, 0, BAY.w, BAY.h);
  c.globalCompositeOperation = 'source-over';
}
