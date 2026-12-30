import { SUBPX, inArea, shapeOverlapsBox, type AreaDef, type CompiledMap, type PlayerConfig, type PlayerState } from '@wiz/sim';

/*
 * How bots find their way: the level as a coarse grid of places a player fits
 * in, and the cheapest way through it for somebody who can levitate, but only
 * so high above the ground. Everything is in pixels. Moving platforms are
 * ignored: levels must not depend on them.
 */

/** Side of a grid cell, and of the finer raster used for straight lines. */
const CELL = 40, FINE = 10;
/** Kept free around a player's box. */
const MARGIN = 2;
/** Doesn't plan to rise further than this above whatever is below. A full mana bar carries a little further. */
const MAX_CLIMB = 540;
/** A fall worth avoiding. */
const DROP = 160;
/** Costs are whole numbers under this, which the queue relies on. */
const MAX_STEP = 64;

export class NavGrid {
  private readonly x: number;
  private readonly y: number;
  readonly cols: number;
  readonly rows: number;
  private readonly fineCols: number;
  private readonly fineRows: number;
  /** Fine raster: something solid here; a player centred here fits. */
  private readonly solid: Uint8Array;
  private readonly fits: Uint8Array;
  /** Per cell: whether a player fits, and how far down the nearest thing to stand on is. */
  private readonly open: Uint8Array;
  private readonly height: Int32Array;
  private readonly areas = new Map<AreaDef, readonly number[]>();

  constructor(map: CompiledMap, player: PlayerConfig) {
    const all = map.solids.filter((s) => !s.path), walls = all.filter((s) => !s.oneWay);
    const px = (u: number): number => Math.floor(u / SUBPX);
    this.x = Math.min(...all.map((s) => px(s.shape.minX)));
    this.y = Math.min(...all.map((s) => px(s.shape.minY)));
    const w = Math.max(...all.map((s) => px(s.shape.maxX))) - this.x, h = Math.max(...all.map((s) => px(s.shape.maxY))) - this.y;
    this.cols = Math.ceil(w / CELL);
    this.rows = Math.ceil(h / CELL);
    this.fineCols = Math.ceil(w / FINE);
    this.fineRows = Math.ceil(h / FINE);

    /** Marks the points of a grid whose surrounding box touches a wall. */
    const mark = (size: number, cols: number, rows: number, hw: number, hh: number): Uint8Array => {
      const hit = new Uint8Array(cols * rows);
      for (const { shape: s } of walls) {
        const c0 = Math.max(0, Math.floor((px(s.minX) - hw - this.x) / size) - 1), c1 = Math.min(cols - 1, Math.ceil((px(s.maxX) + hw - this.x) / size));
        const r0 = Math.max(0, Math.floor((px(s.minY) - hh - this.y) / size) - 1), r1 = Math.min(rows - 1, Math.ceil((px(s.maxY) + hh - this.y) / size));
        for (let r = r0; r <= r1; r++) {
          for (let c = c0; c <= c1; c++) {
            const cx = this.x + (c + 0.5) * size, cy = this.y + (r + 0.5) * size;
            if (shapeOverlapsBox(s, 0, 0, (cx - hw) * SUBPX, (cy - hh) * SUBPX, (cx + hw) * SUBPX, (cy + hh) * SUBPX)) hit[r * cols + c] = 1;
          }
        }
      }
      return hit;
    };
    const flip = (a: Uint8Array): Uint8Array => a.map((v) => 1 - v);
    const hw = player.width / SUBPX / 2 + MARGIN, hh = player.height / SUBPX / 2 + MARGIN;
    this.solid = mark(FINE, this.fineCols, this.fineRows, FINE / 2, FINE / 2);
    this.fits = flip(mark(FINE, this.fineCols, this.fineRows, hw, hh));
    this.open = flip(mark(CELL, this.cols, this.rows, hw, hh));

    const ledge = new Uint8Array(this.cols * this.rows);
    for (const { shape: s } of all.filter((o) => o.oneWay)) {
      const r = Math.floor((px(s.minY) - this.y) / CELL);
      for (let c = Math.floor((px(s.minX) - this.x) / CELL); c <= Math.floor((px(s.maxX) - 1 - this.x) / CELL); c++) ledge[r * this.cols + c] = 1;
    }
    this.height = new Int32Array(this.cols * this.rows);
    for (let c = 0; c < this.cols; c++) {
      let up = 0;
      for (let r = this.rows - 1; r >= 0; r--) {
        const i = r * this.cols + c;
        up = this.open[i] && !ledge[i] ? up + CELL : 0;
        this.height[i] = up;
      }
    }
  }

  center(cell: number): { x: number; y: number } {
    return { x: this.x + ((cell % this.cols) + 0.5) * CELL, y: this.y + (Math.floor(cell / this.cols) + 0.5) * CELL };
  }

  /** Every cell in an area with something to stand on. */
  standing(a: AreaDef): readonly number[] {
    let cells = this.areas.get(a);
    if (!cells) {
      cells = Array.from(this.open.keys()).filter((i) => {
        const { x, y } = this.center(i);
        return this.open[i] === 1 && this.standable(i) && x * SUBPX > a.x && x * SUBPX < a.x + a.w && y * SUBPX > a.y && y * SUBPX < a.y + a.h;
      });
      this.areas.set(a, cells);
    }
    return cells;
  }

  /** Something to stand on right below. */
  standable(cell: number): boolean {
    return this.height[cell]! <= CELL;
  }

  /** Walking on from here in this direction (-1 or 1) means falling a good way. */
  dropAhead(x: number, y: number, dir: number): boolean {
    const c = Math.floor((x - this.x) / CELL) + dir, r = Math.floor((y - this.y) / CELL), i = r * this.cols + c;
    return c >= 0 && c < this.cols && r >= 0 && r < this.rows && this.open[i] === 1 && this.height[i]! > DROP;
  }

  /** The free cell closest to a player centred here, or -1. */
  cellAt(x: number, y: number): number {
    const c = Math.floor((x - this.x) / CELL), r = Math.floor((y - this.y) / CELL);
    let best = -1, least = Infinity;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (c + dc < 0 || r + dr < 0 || c + dc >= this.cols || r + dr >= this.rows) continue;
        const i = (r + dr) * this.cols + c + dc;
        if (!this.open[i]) continue;
        const p = this.center(i), d = Math.hypot(p.x - x, p.y - y) + (this.clear(x, y, p.x, p.y, this.solid, 0) ? 0 : 1000);
        if (d < least) [least, best] = [d, i];
      }
    }
    return best;
  }

  /** Nothing solid between two points. */
  sees(x0: number, y0: number, x1: number, y1: number): boolean {
    return this.clear(x0, y0, x1, y1, this.solid, 0);
  }

  /** A player can go straight from one point to another. */
  passes(x0: number, y0: number, x1: number, y1: number): boolean {
    return this.clear(x0, y0, x1, y1, this.fits, 1);
  }

  private clear(x0: number, y0: number, x1: number, y1: number, raster: Uint8Array, want: number): boolean {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (FINE * 0.8));
    for (let i = 1; i <= n; i++) {
      const c = Math.floor((x0 + ((x1 - x0) * i) / n - this.x) / FINE), r = Math.floor((y0 + ((y1 - y0) * i) / n - this.y) / FINE);
      if (c < 0 || r < 0 || c >= this.fineCols || r >= this.fineRows || raster[r * this.fineCols + c] !== want) return false;
    }
    return true;
  }

  /** The cheapest ways from a cell to everywhere. Cost is about the distance in units of 4 px, more for climbing. */
  routes(from: number): Routes {
    const { cols, rows, open, height } = this, n = cols * rows;
    const cost = new Int32Array(n).fill(-1), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    const queue: number[][] = Array.from({ length: MAX_STEP }, () => []); // by cost, modulo MAX_STEP
    cost[from] = 0;
    queue[0]!.push(from);
    let waiting = 1;
    for (let at = 0; waiting > 0; at++) {
      const bucket = queue[at % MAX_STEP]!;
      for (let k = 0; k < bucket.length; k++) {
        const i = bucket[k]!;
        waiting--;
        if (done[i]) continue;
        done[i] = 1;
        const c = i % cols, r = (i - c) / cols;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const c2 = c + dc, r2 = r + dr, j = r2 * cols + c2;
            if ((dc === 0 && dr === 0) || c2 < 0 || r2 < 0 || c2 >= cols || r2 >= rows || !open[j] || done[j]) continue;
            if (dc !== 0 && dr !== 0 && !(open[r * cols + c2] && open[r2 * cols + c])) continue; // no cutting corners
            if (dr < 0 && height[j]! > MAX_CLIMB) continue;
            const step = dc !== 0 && dr !== 0 ? 14 : 10;
            const total = at + step + (dr < 0 ? 4 + Math.floor(height[j]! / 60) : 0);
            if (cost[j]! >= 0 && cost[j]! <= total) continue;
            cost[j] = total;
            prev[j] = i;
            queue[total % MAX_STEP]!.push(j);
            waiting++;
          }
        }
      }
      bucket.length = 0;
    }
    return { cost, prev };
  }
}

export interface Routes {
  /** To each cell; -1: can't get there. */
  readonly cost: Int32Array;
  /** The cell before each on the way there. */
  readonly prev: Int32Array;
}

const grids = new WeakMap<CompiledMap, NavGrid>();

/** The grid of a level, made once. */
export function navGrid(map: CompiledMap, player: PlayerConfig): NavGrid {
  let g = grids.get(map);
  if (!g) grids.set(map, (g = new NavGrid(map, player)));
  return g;
}

/** Where to head next, relative to the player's centre. */
export interface Heading {
  readonly dx: number;
  readonly dy: number;
  /** How far up it goes from here, without counting on stops before ENOUGH: there is mostly no stopping on the way. */
  readonly climb: number;
}

/** A climb that nearly takes a full mana bar (px). */
const ENOUGH = 400;
/** Ticks between looking for a new way, and how many cells ahead to aim for. */
const REPLAN = 20, AHEAD = 10;
/** Somebody in sight is chosen over somebody this much closer by foot (in cost). */
const SIGHT_BONUS = 150;
/** While holding an area, whoever else is in it comes before all others. */
const INTRUDER = 100_000;
/** Somebody in sight and this close (px) is worth stopping for. */
const NOTICE = 750;
/** Close enough to where it was going (in cost). */
const THERE = 30;
/** How often it goes somewhere else in the level rather than after somebody (%), and the longest it takes over either (ticks). */
const ROAM = 65, ERRAND = 900;

/** What a bot is up to. */
export interface Plan {
  /** Who to fight, if anybody can be reached. */
  readonly target: Readonly<PlayerState> | null;
  readonly visible: boolean;
  readonly heading: Heading;
  /** Going there matters more than keeping a good distance to the target. */
  readonly must: boolean;
}

/**
 * One bot's way around. With an area to hold it goes there, and then for
 * opponents inside or else from place to place in it. Otherwise it goes for whoever is quickest to get to, but in
 * between often heads for a random spawn instead: only ever chasing, everybody
 * would end up at the bottom of the level.
 */
export class Navigator {
  private path: number[] = [];
  private goal = -1;
  private replanIn = 0;
  /** The spawn it is on its way to, or -1, and ticks until it makes up its mind again. */
  private roam = -1;
  private errand = 0;
  /** The area it is holding, and the cell in it that it is on its way to. */
  private area: AreaDef | null = null;
  private post = -1;
  private must = false;

  /** @param random an integer in [0, n) */
  constructor(readonly map: CompiledMap, readonly grid: NavGrid, private readonly random: (n: number) => number) {}

  /**
   * Who to go for and where to head; null when there is nowhere to go.
   * @param area to get into and stay in, if there is one
   */
  plan(me: Readonly<PlayerState>, others: readonly Readonly<PlayerState>[], cfg: PlayerConfig, area: AreaDef | null = null): Plan | null {
    const { grid } = this;
    const mid = (p: Readonly<PlayerState>): { x: number; y: number } => ({ x: (p.x + cfg.width / 2) / SUBPX, y: (p.y + cfg.height / 2) / SUBPX });
    const at = mid(me);
    let target = others.find((p) => p.id === this.goal) ?? null;
    if (area !== this.area) {
      this.area = area;
      this.post = -1;
      this.replanIn = 0;
    }
    if (--this.errand <= 0) {
      this.errand = ERRAND;
      this.roam = this.random(100) < ROAM ? this.random(this.map.spawns.length) : -1;
      this.replanIn = 0;
    }
    if (--this.replanIn <= 0 || (!target && this.path.length === 0)) {
      this.replanIn = REPLAN + this.random(5); // so that not all bots do it in the same tick
      this.path = [];
      target = null;
      this.goal = -1;
      const from = grid.cellAt(at.x, at.y);
      if (from < 0) return null;
      const { cost, prev } = grid.routes(from);
      const inside = area !== null && inArea(area, me.x, me.y, cfg);
      let least = Infinity, end = -1, engaged = false;
      for (const p of others) {
        const q = mid(p), cell = grid.cellAt(q.x, q.y);
        if (cell < 0 || cost[cell]! < 0) continue;
        const intruder = inside && inArea(area, p.x, p.y, cfg);
        const c = cost[cell]! - (grid.sees(at.x, at.y, q.x, q.y) ? SIGHT_BONUS : 0) - (intruder ? INTRUDER : 0);
        if (c < least) [least, end, target, engaged] = [c, cell, p, intruder];
      }
      this.goal = target?.id ?? -1;
      this.must = area !== null && !engaged;
      if (area && this.must) {
        const spots = grid.standing(area);
        if (spots.length > 0 && (this.post < 0 || cost[this.post]! < THERE)) this.post = spots[this.random(spots.length)]!;
        if (this.post >= 0 && cost[this.post]! < 0) this.post = -1; // can't get there: another one next time
        if (this.post >= 0) end = this.post;
      }
      if (end < 0) return null;
      const to = target && mid(target);
      if (!area && to && this.roam >= 0 && !(Math.hypot(to.x - at.x, to.y - at.y) < NOTICE && grid.sees(at.x, at.y, to.x, to.y))) {
        const s = this.map.spawns[this.roam]!, spot = grid.cellAt((s.x + cfg.width / 2) / SUBPX, (s.y + cfg.height / 2) / SUBPX);
        if (spot >= 0 && cost[spot]! >= 0) end = spot;
        if (cost[end]! < THERE) this.errand = 0; // there
      }
      for (let i = end; i >= 0; i = prev[i]!) this.path.push(i);
      this.path.reverse();
    }
    const to = target && mid(target);
    return { target, visible: to !== null && grid.sees(at.x, at.y, to.x, to.y), heading: this.heading(at), must: this.must };
  }

  /** Towards the furthest part of the path, within reach, that is straight ahead. */
  private heading(at: { x: number; y: number }): Heading {
    const { grid, path } = this;
    let near = 0, least = Infinity;
    const points = path.slice(0, 40).map((c) => grid.center(c));
    points.forEach((p, i) => {
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      if (d <= least) [least, near] = [d, i];
    });
    let next = Math.min(near, points.length - 1);
    for (let i = Math.min(points.length - 1, near + AHEAD); i > near; i--) {
      if (!grid.passes(at.x, at.y, points[i]!.x, points[i]!.y)) continue;
      next = i;
      break;
    }
    const p = points[next] ?? at;
    let climb = 0;
    for (let i = near + 1; i < path.length; i++) {
      const c = grid.center(path[i]!);
      climb = Math.max(climb, at.y - c.y);
      if (climb > ENOUGH && grid.standable(path[i]!)) break;
    }
    return { dx: p.x - at.x, dy: p.y - at.y, climb };
  }
}
