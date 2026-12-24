/** Pure geometry for trimming terrain. Everything is in pixels. */

export type Polygon = readonly (readonly [number, number])[];

export interface Segment {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Point in convex polygon, either winding; points on the border count as inside. */
export function contains(poly: Polygon, x: number, y: number): boolean {
  let side = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]!, [bx, by] = poly[(i + 1) % poly.length]!;
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (Math.abs(cross) < 1e-9) continue;
    if (side !== 0 && Math.sign(cross) !== side) return false;
    side = Math.sign(cross);
  }
  return true;
}

/** How finely edges are checked for neighbours, and how far outside them. */
const STEP = 2, PROBE = 1;

/**
 * The parts of poly's outline with open air next to them. Where another
 * solid sits flush against it there is no edge to see, so several solids
 * read as one piece of ground.
 */
export function exposedEdges(poly: Polygon, others: readonly Polygon[]): Segment[] {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  const out: Segment[] = [];
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]!, [bx, by] = poly[(i + 1) % poly.length]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (len === 0) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    let nx = -uy, ny = ux;
    if (nx * (ax - cx) + ny * (ay - cy) < 0) [nx, ny] = [-nx, -ny];
    const n = Math.max(1, Math.ceil(len / STEP));
    const at = (k: number): [number, number] => [ax + ux * ((len * k) / n), ay + uy * ((len * k) / n)];
    let start = -1;
    for (let k = 0; k <= n; k++) {
      const [mx, my] = at(k + 0.5);
      const open = k < n && !others.some((o) => contains(o, mx + nx * PROBE, my + ny * PROBE));
      if (open && start < 0) start = k;
      if (!open && start >= 0) {
        const [x0, y0] = at(start), [x1, y1] = at(k);
        out.push({ x0, y0, x1, y1 });
        start = -1;
      }
    }
  }
  return out;
}
