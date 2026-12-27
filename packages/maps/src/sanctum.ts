import { ledge, path, poly, r, spawn } from './authoring.js';
import type { MapEntry, MapLamp } from './types.js';

/*
 * A big arena, 5600 x 2600 px inside: about three screens each way.
 *
 *   sky      floating islands around a temple        open, long sight lines
 *   middle   keep (rooms) | great hall | spire       tight | open | vertical
 *   bottom   cellar ------- undercroft ------- shaft tight, under everything
 *
 * What it goes by: every place has at least two ways out, and the ways form
 * loops. The best positions (temple, island) can be reached from all sides
 * and have something in the middle that breaks the view. Nothing along the
 * way up is further apart than one full mana bar carries (about 630 px).
 */

const W = 5600;
/** Main floor, and the floor below it. */
const HALL = 2100, DEEP = 2600;

const def: MapEntry['def'] = {
  solids: [
    // Bounds
    r(-40, -40, 40, 3240),
    r(W, -40, 40, 3240),
    r(0, -40, W, 40),
    r(0, DEEP, W, 600),

    // --- Keep (left): cellar, two floors of rooms, roof ---
    // Cellar
    r(560, 2160, 80, 250),
    ledge(640, 2330, 170),
    ledge(330, 2450, 150),
    r(860, 2520, 360, 80),
    r(980, 2440, 160, 80),
    // First floor, a trapdoor to the cellar, door to the hall on the right
    r(0, HALL, 160, 60),
    ledge(160, HALL, 160),
    r(320, HALL, 1180, 60),
    r(720, 1780, 60, 180),
    r(480, 2040, 70, 60),
    ledge(1000, 1940, 220),
    // Second floor, trapdoor at the other end, window over the hall
    r(0, 1720, 1140, 60),
    ledge(1140, 1720, 160),
    r(1300, 1720, 140, 60),
    r(420, 1400, 60, 190),
    ledge(560, 1560, 200),
    r(800, 1640, 80, 80),
    // Wall to the hall
    r(1440, 1240, 60, 320),
    r(1440, 1680, 60, 270),
    // Roof
    r(0, 1340, 200, 60),
    ledge(200, 1340, 160),
    r(360, 1340, 1080, 60),
    poly(620, 1340, 800, 1236, 980, 1340),
    r(0, 1000, 220, 30),

    // --- Great hall (centre) ---
    // Its floor, with two holes down to the undercroft
    r(1500, HALL, 520, 280),
    r(2220, HALL, 1160, 160),
    r(2220, 2260, 330, 120),
    r(3050, 2260, 330, 120),
    r(3580, HALL, 1120, 280),
    // Plinth and low walls
    poly(2480, HALL, 2653, 2000, 2653, HALL),
    r(2653, 2000, 294, 100),
    poly(2947, 2000, 3120, HALL, 2947, HALL),
    r(1690, 2030, 60, 70),
    r(3880, 2020, 60, 80),
    // The island everybody can see
    poly(2540, 1640, 2600, 1580, 3000, 1580, 3060, 1640, 2940, 1740, 2660, 1740),
    r(2770, 1500, 60, 80),
    ledge(2320, 1800, 160),
    ledge(3120, 1800, 160),
    // Sides
    ledge(1500, 1810, 170),
    ledge(1720, 1560, 200),
    ledge(3620, 1700, 200),
    ledge(3300, 1420, 180),
    // Between hall and sky
    poly(2800, 1180, 2880, 1240, 2800, 1300, 2720, 1240),
    ledge(2060, 2590, 120, path([[0, 0], [0, -970]], [360, 360])), // lift from the undercroft
    ledge(1900, 1300, 150, path([[0, 0], [600, 0]], [270, 270])),
    ledge(3200, 1180, 150, path([[0, 0], [650, 0]], [290, 290])),

    // --- Undercroft (below the hall) ---
    r(1700, 2540, 120, 60),
    r(2760, 2480, 80, 120),
    ledge(2620, 2400, 360),
    r(3800, 2530, 160, 70),
    ledge(3380, 2320, 90),
    ledge(3490, 2200, 90),

    // --- Spire (right): terrace, shaft, and stairs behind it ---
    poly(4100, HALL, 4446, 1900, 4446, HALL),
    r(4446, 1900, 254, 200),
    ledge(4180, 1620, 200),
    r(4400, 1340, 300, 40),
    // Left wall, doors to the balcony, the terrace and the undercroft
    r(4700, 900, 60, 300),
    r(4700, 1340, 60, 420),
    r(4700, 1900, 60, 480),
    // Right wall, doors to the stairs
    r(5140, 900, 60, 220),
    r(5140, 1260, 60, 400),
    r(5140, 1800, 60, 660),
    // In the shaft
    ledge(4760, 2380, 130),
    ledge(5010, 2220, 130),
    ledge(4760, 2060, 130),
    ledge(4760, 1900, 150),
    ledge(4990, 1800, 150),
    r(4900, 1600, 100, 60),
    ledge(5010, 1440, 130),
    ledge(4760, 1340, 150),
    ledge(4990, 1260, 150),
    ledge(4860, 1060, 180),
    // Stairs
    r(5380, 2240, 220, 40),
    r(5200, 2020, 170, 40),
    r(5200, 1800, 200, 40),
    r(5420, 1520, 180, 40),
    r(5200, 1260, 180, 40),
    r(5440, 1000, 160, 30),

    // --- Sky ---
    poly(1060, 920, 1110, 880, 1440, 880, 1490, 920, 1400, 990, 1150, 990),
    poly(4000, 860, 4050, 820, 4350, 820, 4400, 860, 4310, 930, 4090, 930),
    // Temple
    r(2480, 700, 640, 50),
    poly(2560, 750, 3040, 750, 2900, 820, 2700, 820),
    r(2780, 550, 40, 150),
    r(2580, 520, 440, 30),
    ledge(1700, 1040, 180),
    ledge(2080, 860, 180),
    ledge(3380, 880, 180),
    ledge(3700, 1020, 180),
    ledge(560, 640, 240),
    ledge(1800, 480, 220),
    ledge(3560, 460, 220),
    ledge(4760, 620, 220),
    ledge(2720, 240, 160),
  ],
  // The first is on the main floor: the backdrop lines up with it.
  spawns: [
    spawn(1860, HALL),
    spawn(4560, 1900), // terrace
    spawn(100, DEEP), // cellar
    spawn(5500, 2240), // foot of the stairs
    spawn(2650, 700), // temple
    spawn(400, HALL), // keep, first floor
    spawn(4200, 820), // right island
    spawn(2620, DEEP), // undercroft
    spawn(1250, 880), // left island
    spawn(3740, HALL),
    spawn(1040, 1720), // keep, second floor
    spawn(5300, 1260), // top of the stairs
    spawn(110, 1000), // over the roof
    spawn(4550, 1340), // balcony
  ],
};

const post = (x: number, y: number): MapLamp => ({ kind: 'post', x, y });
const hanging = (x: number, y: number, length = 55): MapLamp => ({ kind: 'hanging', x, y, length });

const lamps: readonly MapLamp[] = [
  // Keep
  hanging(400, 2160, 90), hanging(1200, 2160, 120),
  hanging(560, 1780), hanging(1090, 1780),
  hanging(120, 1400), hanging(1000, 1400),
  post(480, 1340), post(1200, 1340), hanging(110, 1030),
  // Hall
  post(1610, HALL), post(2400, HALL), post(3240, HALL), post(4000, HALL),
  hanging(2800, 1740), post(2680, 1580), hanging(1820, 1570), hanging(3720, 1710), hanging(2800, 1300),
  // Undercroft
  hanging(1700, 2380), hanging(2800, 2260), hanging(3900, 2380),
  // Spire
  post(4640, 1900), hanging(4500, 1380), hanging(4825, 2390), hanging(4950, 1660), hanging(4950, 1070),
  hanging(5500, 2280), hanging(5300, 1840), hanging(5500, 1560), hanging(5300, 1300),
  // Sky
  hanging(1275, 990), hanging(4200, 930), hanging(2800, 820), post(2520, 700), post(3080, 700),
  hanging(680, 650), hanging(1910, 490), hanging(3670, 470), hanging(4870, 630),
];

export const sanctum: MapEntry = { id: 'sanctum', name: 'Sanctum', theme: 'emerald', def, labels: [], lamps };
