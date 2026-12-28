import { area, ledge, path, poly, r, spawn } from './authoring.js';
import type { LampColor, MapEntry, MapLamp } from './types.js';

/*
 * The level of the main mode (docs/GAME_MODE.md), 4600 x 2400 px inside. Three
 * shrine areas in a triangle, with everything else there to connect them:
 *
 *   terrace |    CROWN    | terrace
 *    COURT  |  crossing   |  WELL
 *    ----------- tunnel ---'
 *
 * Each area asks for something else:
 *   Court  a floor to brawl on, with a gallery above that is worth holding
 *   Well   height: a tower in a basin, whoever is on top is seen by everybody
 *   Crown  islands without a floor: being knocked off is as good as a kill
 *
 * What it goes by: each area is a little larger than a screen, has at least
 * four ways in at different heights, and one thing in the middle that breaks
 * the view. Every way is part of a loop. The left and right side of the level
 * are as far from everything; steps up are 360 px at most, an easy levitation.
 */

const W = 4600;
/** Main floor, tunnel floor, and the terraces on the roofs of the Court and the Well. */
const FLOOR = 2160, DEEP = 2400, ROOF = 1100;

/** The same on the left and on the right side of the level. */
const both = (x: number, y: number, w: number, h: number) => [r(x, y, w, h), r(W - x - w, y, w, h)];
const ledges = (x: number, y: number, w: number) => [ledge(x, y, w), ledge(W - x - w, y, w)];

const def: MapEntry['def'] = {
  solids: [
    // Bounds
    r(-40, -40, 40, 3040),
    r(W, -40, 40, 3040),
    r(0, -40, W, 40),
    r(0, DEEP, W, 600),

    // Main floor, with a trapdoor in the Court and a hole in the crossing. It ends at the basin of the Well.
    r(0, FLOOR, 360, 80),
    ledge(360, FLOOR, 160),
    r(520, FLOOR, 1680, 80),
    ledge(2200, FLOOR, 200),
    r(2400, FLOOR, 950, 80),
    poly(3890, DEEP, 4150, FLOOR, 4150, DEEP),
    r(4150, FLOOR, 450, 240),

    // --- Court (left) ---
    poly(560, FLOOR, 700, 2080, 700, FLOOR),
    r(700, 2080, 300, 80),
    poly(1000, 2080, 1140, FLOOR, 1000, FLOOR),
    ledge(180, 1960, 220),
    ledge(1300, 1960, 220),
    // Gallery, split in two by a wall
    r(680, 1800, 340, 40),
    r(825, 1560, 50, 240),
    ledge(330, 1700, 220),
    ledge(1150, 1700, 220),
    ledge(540, 1420, 170),
    ledge(990, 1420, 170),

    // --- Well (right) ---
    // The tower, and shelves on alternating sides
    r(3700, 1580, 100, 520),
    r(3630, 1540, 240, 40),
    ledge(3550, 2040, 150),
    ledge(3800, 1920, 150),
    ledge(3550, 1780, 150),
    // Around it
    ledge(3040, 1880, 200),
    ledge(4270, 1880, 200),
    ledge(3200, 1600, 180),
    ledge(4100, 1640, 180),
    ledge(3380, 1360, 160),
    ledge(4240, 1370, 160),
    r(3290, 2110, 60, 50),

    // --- Walls between them and the crossing: open below and above ---
    ...both(1700, 1580, 60, 320),

    // --- Crossing (centre) ---
    ...both(1940, 2090, 50, 70),
    ...ledges(1800, 1920, 180),
    ...both(1990, 1700, 170, 40),
    ...ledges(1780, 1460, 170),
    ...ledges(2010, 1200, 150),
    ledge(2230, 2140, 140, path([[0, 0], [0, -960]], [330, 330])), // lift to the Crown

    // --- Roofs, each with two trapdoors ---
    r(0, ROOF, 240, 60),
    ledge(240, ROOF, 180),
    r(420, ROOF, 560, 60),
    ledge(980, ROOF, 180),
    r(1160, ROOF, 300, 60),
    r(3140, ROOF, 260, 60),
    ledge(3400, ROOF, 180),
    r(3580, ROOF, 640, 60),
    ledge(4220, ROOF, 180),
    r(4400, ROOF, 200, 60),
    // Terraces: a parapet towards the Crown, and a raised walk
    ...both(1390, 1020, 40, 80),
    ...both(480, 820, 340, 40),
    ...ledges(130, 860, 180),
    ...ledges(960, 780, 190),
    ...ledges(560, 520, 180),

    // --- Crown (top centre) ---
    // Main island under a canopy, with a wall hanging from it
    poly(2050, 860, 2100, 820, 2500, 820, 2550, 860, 2430, 940, 2170, 940),
    r(2130, 500, 340, 36),
    r(2275, 536, 50, 130),
    // Islands beside it
    poly(1560, 950, 1590, 920, 1830, 920, 1860, 950, 1790, 1010, 1630, 1010),
    poly(2740, 950, 2770, 920, 3010, 920, 3040, 950, 2970, 1010, 2810, 1010),
    ...ledges(1840, 660, 170),
    ...ledges(1530, 560, 180),
    ...ledges(1870, 330, 180),
  ],
  // The first is on the main floor: the backdrop lines up with it.
  spawns: [
    spawn(1900, FLOOR), // crossing
    spawn(2660, FLOOR),
    spawn(150, FLOOR), // Court
    spawn(840, 2080),
    spawn(3090, FLOOR), // Well
    spawn(4450, FLOOR),
    spawn(3500, DEEP),
    spawn(1300, DEEP), // tunnel
    spawn(120, ROOF), // terraces
    spawn(800, ROOF),
    spawn(4460, ROOF),
    spawn(3780, ROOF),
    spawn(1700, 920), // Crown
    spawn(2880, 920),
    spawn(2290, 820),
  ],
  // The first two sides mirror each other.
  starts: [
    [spawn(600, ROOF), spawn(660, ROOF), spawn(720, ROOF)],
    [spawn(W - 620, ROOF), spawn(W - 680, ROOF), spawn(W - 740, ROOF)],
    [spawn(2290, DEEP), spawn(2230, DEEP), spawn(2350, DEEP)],
    [spawn(100, FLOOR), spawn(160, FLOOR), spawn(220, FLOOR)],
    [spawn(4480, FLOOR), spawn(4420, FLOOR), spawn(4360, FLOOR)],
  ],
  shrines: [
    area(0, 1160, 1700, 1000), // Court
    area(2900, 1300, 1700, 1100), // Well
    area(1450, 160, 1700, 960), // Crown
  ],
};

const lit = (color: LampColor, ...lamps: MapLamp[]): MapLamp[] => lamps.map((l) => ({ ...l, color }));
const post = (x: number, y: number): MapLamp => ({ kind: 'post', x, y });
const hanging = (x: number, y: number, length = 55): MapLamp => ({ kind: 'hanging', x, y, length });

const lamps: readonly MapLamp[] = [
  // Each area has its own light, so that a glance tells where you are.
  ...lit('ember',
    post(60, FLOOR), post(720, 2080), post(980, 2080), post(1250, FLOOR), post(1600, FLOOR),
    hanging(850, 1840), hanging(290, 1970), hanging(1410, 1970), hanging(440, 1710), hanging(1260, 1710), hanging(625, 1430), hanging(1075, 1430),
    hanging(120, 1160, 90), hanging(700, 1160, 90), hanging(1300, 1160, 90)),
  ...lit('ice',
    post(2960, FLOOR), post(4250, FLOOR), post(4550, FLOOR), post(3400, DEEP), hanging(3750, 2100, 70), post(3850, DEEP),
    post(3660, 1540), post(3840, 1540), hanging(3140, 1890), hanging(4370, 1890), hanging(3290, 1610), hanging(4190, 1650), hanging(3600, 1790), hanging(3890, 1930),
    hanging(3300, 1160, 90), hanging(3900, 1160, 90), hanging(4500, 1160, 90)),
  ...lit('moon',
    post(2130, 820), post(2470, 820), hanging(2300, 940), post(1620, 920), post(2980, 920), hanging(2190, 536), hanging(2410, 536),
    hanging(1925, 670), hanging(2675, 670), hanging(1620, 570), hanging(2980, 570), hanging(1960, 340), hanging(2640, 340)),
  // In between: the crossing, the tunnel and the terraces.
  post(1850, FLOOR), post(2750, FLOOR), hanging(2075, 1740), hanging(2525, 1740), hanging(1865, 1470), hanging(2735, 1470), hanging(2085, 1210), hanging(2515, 1210),
  hanging(150, 2240, 50), hanging(800, 2240, 50), hanging(1400, 2240, 50), hanging(2000, 2240, 50), hanging(2600, 2240, 50), hanging(3150, 2240, 50),
  post(60, ROOF), post(460, ROOF), post(1250, ROOF), hanging(650, 860), hanging(1055, 790), hanging(650, 530),
  post(W - 60, ROOF), post(W - 460, ROOF), post(W - 1250, ROOF), hanging(W - 650, 860), hanging(W - 1055, 790), hanging(W - 650, 530),
];

export const triad: MapEntry = {
  id: 'triad', name: 'Triad', theme: 'emerald', def, lamps, shrineNames: ['Court', 'Well', 'Crown'],
  labels: [{ x: 850, y: 1300, text: 'Court' }, { x: 3750, y: 1400, text: 'Well' }, { x: 2300, y: 260, text: 'Crown' }],
};
