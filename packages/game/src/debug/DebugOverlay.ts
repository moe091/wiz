import Phaser from 'phaser';
import type { MapLabel } from '@wiz/maps';
import type { PlayerState } from '@wiz/sim';
import type { FrameResult } from '../core/GameLoop.js';
import type { RenderView } from '../core/RenderView.js';
import { mapBounds, polygonPoints, toPx } from '../render/draw.js';
import type { GameScene, SceneLayer } from '../render/GameScene.js';

export interface DebugOptions {
  trail: boolean;
  velocity: boolean;
  contacts: boolean;
  grid: boolean;
  labels: boolean;
  /** Collision boxes of players and projectiles, over whatever art is drawn. */
  hitboxes: boolean;
}

const enum TrailKind { Ground, Air, Dash, Levitate }
const TRAIL_COLOR = [0x5e81ac, 0x88c0d0, 0xb48ead, 0xa3be8c];
const TRAIL_LEN = 300;
const COLORS = { contact: 0xffd166, velocity: 0xff6b6b, grid: 0xffffff, hitbox: 0x00e5ff, projectileBox: 0xff2020 };
/** How long the box of a projectile stays where it hit, fading (ms). */
const IMPACT_MS = 700;
const MOVEMENT_EVENTS = new Set(['jump', 'land', 'dash', 'dropThrough', 'crushed']);

function kindOf(p: Readonly<PlayerState>): TrailKind {
  if (p.dashTicks > 0) return TrailKind.Dash;
  if (p.grounded) return TrailKind.Ground;
  if (p.levitating) return TrailKind.Levitate;
  return TrailKind.Air;
}

/** World-space debug drawing: trails, velocity, ground contact, grid, labels, event popups. */
export class DebugOverlay implements SceneLayer {
  readonly opts: DebugOptions = { trail: true, velocity: true, contacts: false, grid: false, labels: true, hitboxes: false };
  private scene!: GameScene;
  private under!: Phaser.GameObjects.Graphics;
  private over!: Phaser.GameObjects.Graphics;
  private grid!: Phaser.GameObjects.Graphics;
  private labelTexts: Phaser.GameObjects.Text[] = [];
  private readonly trails = new Map<number, { x: number; y: number; kind: TrailKind }[]>();
  private lastTick = -1;
  /** The box each projectile was last seen with, by caster and spawn tick, and those that have hit something. */
  private boxes = new Map<string, { size: number; tail: number }>();
  private impacts: { x: number; y: number; size: number; tail: number; age: number }[] = [];

  constructor(private readonly labels: readonly MapLabel[]) {}

  create(scene: GameScene): void {
    this.scene = scene;
    const b = mapBounds(scene.loop.session.map);
    this.grid = scene.add.graphics().setDepth(-1);
    this.grid.lineStyle(1, COLORS.grid, 0.06);
    for (let gx = Math.floor(b.x / 64) * 64; gx <= b.x + b.w; gx += 64) this.grid.lineBetween(gx, b.y, gx, b.y + b.h);
    for (let gy = Math.floor(b.y / 64) * 64; gy <= b.y + b.h; gy += 64) this.grid.lineBetween(b.x, gy, b.x + b.w, gy);
    this.labelTexts = this.labels.map((l) =>
      scene.add.text(l.x, l.y, l.text, { fontFamily: 'monospace', fontSize: '13px', color: '#d8dee9' }).setOrigin(0.5, 0).setAlpha(0.7),
    );
    this.under = scene.add.graphics().setDepth(9);
    this.over = scene.add.graphics().setDepth(16);
  }

  clearTrails(): void {
    this.trails.clear();
  }

  /** Shows nothing until the next update. */
  hide(): void {
    this.clearTrails();
    this.under.clear();
    this.over.clear();
    this.grid.setVisible(false);
    for (const t of this.labelTexts) t.setVisible(false);
  }

  update({ view, events }: FrameResult, frameMs: number): void {
    if (view.tick < this.lastTick) this.clearTrails(); // session was reset
    if (view.tick !== this.lastTick) this.record(view);
    this.lastTick = view.tick;

    this.grid.setVisible(this.opts.grid);
    for (const t of this.labelTexts) t.setVisible(this.opts.labels);

    const cfg = view.playerConfig;
    const w = toPx(cfg.width), h = toPx(cfg.height);
    const under = this.under.clear();
    const over = this.over.clear();

    if (this.opts.trail) {
      for (const trail of this.trails.values()) {
        for (const t of trail) {
          under.fillStyle(TRAIL_COLOR[t.kind]!, 0.5);
          under.fillRect(t.x + w / 2 - 1.5, t.y + h - 1.5, 3, 3);
        }
      }
    }

    if (this.opts.hitboxes) {
      over.lineStyle(1, COLORS.hitbox, 1);
      for (const pose of view.players.values()) if (pose.state.respawnTicks === 0) over.strokeRect(pose.x, pose.y, w, h);
      const box = (x: number, y: number, size: number, tail: number, alpha: number): void => {
        over.fillStyle(COLORS.projectileBox, 0.35 * alpha).fillRect(x - size / 2, y - size / 2 - tail, size, size + tail);
        over.lineStyle(1, COLORS.projectileBox, alpha).strokeRect(x - size / 2, y - size / 2 - tail, size, size + tail);
      };
      // Many hit someone the moment they appear, so also show where.
      for (const e of events) {
        if (e.type !== 'explode') continue;
        const { size, tail } = this.boxes.get(`${e.player}:${e.value}`) ?? { size: toPx(view.spellOf(view.players.get(e.player)?.state, e.other)?.size ?? 0), tail: 0 };
        this.impacts.push({ x: toPx(e.x), y: toPx(e.y), size, tail, age: 0 });
      }
      this.boxes = new Map(view.projectiles.map((q) => [q.key, q]));
      for (const q of view.projectiles) box(q.x, q.y, q.size, q.tail, 1);
      for (const { shape, x, y, dirX, dirY, reach, width } of view.fields) {
        const fx = x + dirX * reach, fy = y + dirY * reach, sx = (-dirY * width) / 2, sy = (dirX * width) / 2;
        const start = shape === 'beam' ? [{ x: x - sx, y: y - sy }, { x: x + sx, y: y + sy }] : [{ x, y }];
        const outline = [...start, { x: fx + sx, y: fy + sy }, { x: fx - sx, y: fy - sy }].map((v) => new Phaser.Math.Vector2(v.x, v.y));
        over.fillStyle(COLORS.projectileBox, 0.35).fillPoints(outline, true);
        over.lineStyle(1, COLORS.projectileBox, 1).strokePoints(outline, true, true);
      }
      this.impacts = this.impacts.filter((i) => (i.age += frameMs) < IMPACT_MS);
      for (const i of this.impacts) box(i.x, i.y, i.size, i.tail, 1 - i.age / IMPACT_MS);
    }

    for (const pose of view.players.values()) {
      const p = pose.state;
      if (this.opts.contacts && p.groundId >= 0) {
        const s = view.map.solids[p.groundId]!;
        const o = view.solidOffsets.get(p.groundId) ?? { x: 0, y: 0 };
        over.lineStyle(2, COLORS.contact, 1);
        over.strokePoints(polygonPoints(s.shape.verts, o.x, o.y), true, true);
      }
      if (this.opts.velocity) {
        const cx = pose.x + w / 2, cy = pose.y + h / 2;
        over.lineStyle(2, COLORS.velocity, 0.9);
        over.lineBetween(cx, cy, cx + toPx(p.vx) * 4, cy + toPx(p.vy) * 4);
      }
    }

    for (const e of events) {
      if (!MOVEMENT_EVENTS.has(e.type)) continue; // combat events are drawn by the game's effects
      const pose = view.players.get(e.player);
      if (!pose) continue;
      const t = this.scene.add.text(pose.x + w / 2, pose.y - 14, e.type, {
        fontFamily: 'monospace', fontSize: '11px', color: e.type === 'crushed' ? '#ff6b6b' : '#eceff4',
      }).setOrigin(0.5, 1).setDepth(20);
      this.scene.tweens.add({ targets: t, y: t.y - 24, alpha: 0, duration: 700, onComplete: () => t.destroy() });
    }
  }

  private record(view: RenderView): void {
    for (const [id, pose] of view.players) {
      let trail = this.trails.get(id);
      if (!trail) {
        trail = [];
        this.trails.set(id, trail);
      }
      trail.push({ x: pose.x, y: pose.y, kind: kindOf(pose.state) });
      if (trail.length > TRAIL_LEN) trail.shift();
    }
  }
}
