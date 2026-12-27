import { px, rect, type PathDef, type SolidDef } from '@wiz/sim';
import type { MapEntry, MapLabel, MapLamp } from './types.js';

/** Authoring helpers in pixels. */
const r = (x: number, y: number, w: number, h: number, opts: { oneWay?: boolean; path?: PathDef } = {}): SolidDef =>
  rect(px(x), px(y), px(w), px(h), opts);
const poly = (...pts: number[]): SolidDef => ({ verts: pts.map(px) });
const path = (points: [number, number][], segmentTicks: number[], phase = 0): PathDef => ({
  points: points.map(([x, y]) => [px(x), px(y)] as const),
  segmentTicks,
  phase,
});

const FLOOR = 1400;
const PLAYER_H = 36;
/** Standing on something whose top is at `top`. */
const spawn = (x: number, top: number): MapEntry['def']['spawns'][number] => ({ x: px(x), y: px(top - PLAYER_H) });

/** Also the movement test course. Coordinates in pixels, floor top at y = 1400. */
const def: MapEntry['def'] = {
  solids: [
    // Bounds
    r(-40, -440, 40, 2280),
    r(4000, -440, 40, 2280),
    r(-40, -440, 4080, 40),

    // Floors with a pit between 1500 and 1700
    r(0, FLOOR, 1500, 400),
    r(1700, FLOOR, 2300, 400),
    r(1500, FLOOR + 150, 200, 250),

    // 30° up, plateau, 45° down
    poly(400, FLOOR, 573, 1300, 573, FLOOR),
    r(573, 1300, 127, 100),
    poly(700, 1300, 800, FLOOR, 700, FLOOR),

    // 50° up (the walkable limit), plateau, 60° down
    poly(900, FLOOR, 984, 1300, 984, FLOOR),
    r(984, 1300, 66, 100),
    poly(1050, 1300, 1108, FLOOR, 1050, FLOOR),

    // 60° peak: too steep to walk over
    poly(1220, FLOOR, 1278, 1300, 1336, FLOOR),

    // Floating convex shapes
    poly(250, 1100, 300, 1150, 250, 1200, 200, 1150),
    poly(600, 1080, 700, 1120, 690, 1145, 590, 1105),

    // One-way tower
    r(1750, 1300, 150, 10, { oneWay: true }),
    r(1880, 1200, 150, 10, { oneWay: true }),
    r(1750, 1100, 150, 10, { oneWay: true }),
    r(1880, 1000, 150, 10, { oneWay: true }),
    r(1750, 900, 150, 10, { oneWay: true }),

    // Dash tunnel: 40px gap under a low ceiling
    r(2900, 1250, 300, 110),

    // Levitation zone
    r(3560, 1050, 120, 10, { oneWay: true }),
    r(3700, 700, 300, 30),

    // Moving platforms
    r(2100, 1390, 120, 16, { path: path([[0, 0], [0, -560]], [180, 180]) }), // elevator
    r(2300, 1150, 140, 16, { path: path([[0, 0], [360, 0]], [150, 150]) }),
    r(2450, 800, 100, 16, { path: path([[0, 0], [200, 0], [200, 200], [0, 200]], [90, 90, 90, 90]) }),
    r(3300, 1000, 120, 120, { path: path([[0, 0], [0, 280]], [50, 110]) }), // crusher
    r(1750, 800, 100, 10, { oneWay: true, path: path([[0, 0], [300, -200]], [120, 120]) }),
  ],
  // All over the level. A round fills them in this order, so neighbours are far apart in it.
  spawns: [
    spawn(150, FLOOR),
    spawn(3600, FLOOR),
    spawn(1812, 900), // top of the one-way tower
    spawn(3050, 1250), // on the dash tunnel
    spawn(625, 1300), // first plateau
    spawn(3850, 700), // high ledge
    spawn(1150, FLOOR), // between the hills
    spawn(2420, FLOOR), // under the movers
  ],
};

const labels: readonly MapLabel[] = [
  { x: 150, y: 1440, text: 'spawn' },
  { x: 600, y: 1440, text: '30° up / 45° down' },
  { x: 1000, y: 1440, text: '50° (max) / 60° down' },
  { x: 1278, y: 1440, text: '60° peak' },
  { x: 1600, y: 1440, text: 'pit' },
  { x: 1890, y: 1440, text: 'one-way tower (↓+jump drops)' },
  { x: 2160, y: 1440, text: 'elevator' },
  { x: 2550, y: 1440, text: 'movers' },
  { x: 3050, y: 1440, text: 'dash tunnel' },
  { x: 3360, y: 1440, text: 'crusher' },
  { x: 3800, y: 1440, text: 'levitate up' },
];

/** Spread out so there is real darkness between them. */
const lamps: readonly MapLamp[] = [
  { kind: 'hanging', x: 250, y: 1200, length: 50 }, // under the floating diamond
  { kind: 'post', x: 850, y: FLOOR },
  { kind: 'hanging', x: 1825, y: 910, length: 50 }, // one-way tower
  { kind: 'post', x: 2280, y: FLOOR },
  { kind: 'post', x: 2840, y: FLOOR }, // dash tunnel entrance
  { kind: 'post', x: 3500, y: FLOOR },
  { kind: 'hanging', x: 3850, y: 730, length: 60 }, // under the high ledge
  // From the ceiling, for fights up in the air
  { kind: 'hanging', x: 1150, y: -400, length: 1050 },
  { kind: 'hanging', x: 2850, y: -400, length: 1100 },
];

export const level1: MapEntry = { id: 'level1', name: 'Level 1', theme: 'emerald', def, labels, lamps };
