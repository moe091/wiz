import { shapeContactBox, shapeOverlapsBox, shapeSweptContact, type Contact } from './geometry.js';
import { pathOffset, type CompiledMap, type Solid } from './map.js';

/** Pass as oneWayBottom to ignore one-way solids entirely. */
export const NO_ONE_WAY = Number.POSITIVE_INFINITY;

const CELL_SHIFT = 15; // 128 px cells

/**
 * Collision queries over the map's solids. Static solids are bucketed in a
 * uniform grid; kinematic solids are few and checked directly. Query results
 * never depend on iteration order: callers get the lowest matching index.
 *
 * `oneWayBottom` is the bottom edge of the moving box at the start of its
 * move. A one-way solid only takes part when that bottom was at or above its
 * top, i.e. the box is coming down onto it.
 */
export class Collider {
  readonly solids: readonly Solid[];
  private readonly offX: number[];
  private readonly offY: number[];
  private readonly gridX: number;
  private readonly gridY: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: number[][];
  private readonly stamps: Int32Array;
  private stamp = 0;
  private readonly staticCount: number;
  private readonly tmp = { x: 0, y: 0 };

  constructor(map: CompiledMap) {
    this.solids = map.solids;
    this.staticCount = map.staticCount;
    this.offX = map.solids.map(() => 0);
    this.offY = map.solids.map(() => 0);
    this.stamps = new Int32Array(map.solids.length);

    let minX = 0, minY = 0, maxX = 0, maxY = 0;
    for (let i = 0; i < this.staticCount; i++) {
      const s = map.solids[i]!.shape;
      if (i === 0 || s.minX < minX) minX = s.minX;
      if (i === 0 || s.minY < minY) minY = s.minY;
      if (i === 0 || s.maxX > maxX) maxX = s.maxX;
      if (i === 0 || s.maxY > maxY) maxY = s.maxY;
    }
    this.gridX = minX >> CELL_SHIFT;
    this.gridY = minY >> CELL_SHIFT;
    this.cols = (maxX >> CELL_SHIFT) - this.gridX + 1;
    this.rows = (maxY >> CELL_SHIFT) - this.gridY + 1;
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
    for (let i = 0; i < this.staticCount; i++) {
      const s = map.solids[i]!.shape;
      this.forCells(s.minX, s.minY, s.maxX, s.maxY, (cell) => cell.push(i));
    }
  }

  /** Positions every kinematic solid for the given tick. */
  setTick(tick: number): void {
    for (let i = this.staticCount; i < this.solids.length; i++) {
      pathOffset(this.solids[i]!.path!, tick, this.tmp);
      this.offX[i] = this.tmp.x;
      this.offY[i] = this.tmp.y;
    }
  }

  setOffset(i: number, x: number, y: number): void {
    this.offX[i] = x;
    this.offY[i] = y;
  }

  offsetX(i: number): number {
    return this.offX[i]!;
  }

  offsetY(i: number): number {
    return this.offY[i]!;
  }

  /** Top edge of a solid at its current offset. */
  top(i: number): number {
    return this.solids[i]!.shape.minY + this.offY[i]!;
  }

  overlapsSolid(i: number, x0: number, y0: number, x1: number, y1: number): boolean {
    return shapeOverlapsBox(this.solids[i]!.shape, this.offX[i]!, this.offY[i]!, x0, y0, x1, y1);
  }

  contact(i: number, x0: number, y0: number, x1: number, y1: number, out: Contact): void {
    shapeContactBox(this.solids[i]!.shape, this.offX[i]!, this.offY[i]!, x0, y0, x1, y1, out);
  }

  /** Face of solid i hit when the box is nudged by (dx, dy). See shapeSweptContact. */
  sweptContact(
    i: number, x0: number, y0: number, x1: number, y1: number, dx: number, dy: number, out: Contact,
  ): boolean {
    return shapeSweptContact(this.solids[i]!.shape, this.offX[i]!, this.offY[i]!, x0, y0, x1, y1, dx, dy, out);
  }

  /** Lowest-index solid overlapping the box, or -1. */
  firstOverlap(x0: number, y0: number, x1: number, y1: number, oneWayBottom: number, ignore: number): number {
    return this.query(x0, y0, x1, y1, oneWayBottom, ignore, null);
  }

  /** Every solid overlapping the box, ascending, written into `out`. */
  allOverlaps(
    x0: number, y0: number, x1: number, y1: number,
    oneWayBottom: number, ignore: number, out: number[],
  ): void {
    out.length = 0;
    this.query(x0, y0, x1, y1, oneWayBottom, ignore, out);
    out.sort((a, b) => a - b);
  }

  private query(
    x0: number, y0: number, x1: number, y1: number,
    oneWayBottom: number, ignore: number, out: number[] | null,
  ): number {
    if (++this.stamp > 0x3fffffff) {
      this.stamps.fill(0);
      this.stamp = 1;
    }
    let best = -1;
    const test = (i: number): void => {
      if (i === ignore || (best >= 0 && i > best && !out)) return;
      const s = this.solids[i]!;
      if (s.oneWay && !(oneWayBottom <= s.shape.minY + this.offY[i]!)) return;
      if (!shapeOverlapsBox(s.shape, this.offX[i]!, this.offY[i]!, x0, y0, x1, y1)) return;
      if (best < 0 || i < best) best = i;
      out?.push(i);
    };
    this.forCells(x0, y0, x1 - 1, y1 - 1, (cell) => {
      for (let k = 0; k < cell.length; k++) {
        const i = cell[k]!;
        if (this.stamps[i] === this.stamp) continue;
        this.stamps[i] = this.stamp;
        test(i);
      }
    });
    for (let i = this.staticCount; i < this.solids.length; i++) test(i);
    return best;
  }

  private forCells(x0: number, y0: number, x1: number, y1: number, fn: (cell: number[]) => void): void {
    const cx0 = Math.max((x0 >> CELL_SHIFT) - this.gridX, 0);
    const cy0 = Math.max((y0 >> CELL_SHIFT) - this.gridY, 0);
    const cx1 = Math.min((x1 >> CELL_SHIFT) - this.gridX, this.cols - 1);
    const cy1 = Math.min((y1 >> CELL_SHIFT) - this.gridY, this.rows - 1);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) fn(this.cells[cy * this.cols + cx]!);
    }
  }
}
