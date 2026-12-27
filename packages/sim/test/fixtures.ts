import {
  AIM_STEPS, Button, Simulation, px, rect, type InputFrame, type MapDef, type SimulationOptions,
} from '../src/index.js';

export const FLOOR_Y = px(600);
export const PLAYER_W = px(20);
export const PLAYER_H = px(36);

/** Spawn coordinate (top-left) for a player standing on y = floorTop. */
export function standing(xPx: number, floorTop = FLOOR_Y): { x: number; y: number } {
  return { x: px(xPx), y: floorTop - PLAYER_H };
}

/** Flat floor with walls, made of 50px tiles so every tile edge is a seam. */
export function flatMap(extra: MapDef['solids'] = [], spawns = [standing(100)]): MapDef {
  const tiles = Array.from({ length: 40 }, (_, i) => rect(px(i * 50), FLOOR_Y, px(50), px(40)));
  return {
    solids: [
      ...tiles,
      rect(px(-40), 0, px(40), px(640)),
      rect(px(2000), 0, px(40), px(640)),
      ...extra,
    ],
    spawns,
  };
}

/**
 * Arena with every kind of geometry the controller handles: seams, a walkable
 * slope, a steep slope, one-way platforms, a ceiling and moving platforms.
 * Used by the fuzz and golden-replay tests.
 */
export function arenaMap(): MapDef {
  return {
    solids: [
      rect(0, FLOOR_Y, px(800), px(40)),
      rect(px(800), FLOOR_Y, px(800), px(40)),
      rect(px(-40), px(-200), px(40), px(840)),
      rect(px(1600), px(-200), px(40), px(840)),
      rect(0, px(-240), px(1600), px(40)),
      // 45° ramp up to a plateau
      { verts: [px(300), FLOOR_Y, px(450), FLOOR_Y - px(150), px(450), FLOOR_Y] },
      rect(px(450), FLOOR_Y - px(150), px(100), px(150)),
      // steep (~60°) slope
      { verts: [px(700), FLOOR_Y, px(800), FLOOR_Y - px(173), px(800), FLOOR_Y] },
      // rotated block
      { verts: [px(1000), px(300), px(1060), px(330), px(1030), px(390), px(970), px(360)] },
      rect(px(100), px(450), px(150), px(10), { oneWay: true }),
      rect(px(600), px(380), px(120), px(10), { oneWay: true }),
      rect(px(1100), px(470), px(120), px(16), {
        path: { points: [[0, 0], [px(250), 0]], segmentTicks: [120, 120] },
      }),
      rect(px(1400), px(250), px(100), px(16), {
        path: { points: [[0, 0], [0, px(260)]], segmentTicks: [90, 90], phase: 30 },
      }),
      rect(px(850), px(200), px(100), px(10), {
        oneWay: true,
        path: { points: [[0, 0], [0, px(200)], [px(150), px(200)]], segmentTicks: [100, 80, 140] },
      }),
    ],
    spawns: [
      standing(60), standing(200), standing(600), standing(900),
      standing(1150), standing(1300), standing(1500), standing(250),
    ],
  };
}

export function makeSim(map: MapDef, options: SimulationOptions = {}): Simulation {
  return new Simulation(map, options);
}

/** An input frame with just buttons. */
export function press(buttons: number): InputFrame {
  return { buttons, aim: 0, viewDelay: 0, pointX: 0, pointY: 0 };
}

/** Holds `buttons` for `ticks` steps. */
export function hold(sim: Simulation, id: number, buttons: number, ticks: number): void {
  sim.setInput(id, press(buttons));
  for (let i = 0; i < ticks; i++) sim.step();
}

/** Small seeded PRNG for generating test inputs (separate from sim state). */
export function testRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/** Plausible "player-like" input stream: buttons change occasionally, aim drifts. */
export function randomInputs(seed: number, players: number, ticks: number): InputFrame[][] {
  const rnd = testRng(seed);
  const cur: InputFrame[] = new Array<InputFrame>(players).fill({ buttons: 0, aim: 0, viewDelay: 0, pointX: 600, pointY: 300 });
  const out: InputFrame[][] = [];
  for (let t = 0; t < ticks; t++) {
    for (let p = 0; p < players; p++) {
      const prev = cur[p]!;
      let buttons = prev.buttons;
      if (rnd() % 8 === 0) {
        buttons = rnd() & 0x1ff;
        if ((buttons & Button.Left) && (buttons & Button.Right) && rnd() % 2) buttons &= ~Button.Left;
      }
      const aim = (prev.aim + (rnd() % 65) - 32 + AIM_STEPS) % AIM_STEPS;
      cur[p] = { buttons, aim, viewDelay: rnd() % 12, pointX: prev.pointX + (rnd() % 41) - 18, pointY: prev.pointY + (rnd() % 41) - 18 };
    }
    out.push([...cur]);
  }
  return out;
}
