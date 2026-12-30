import { describe, expect, it } from 'vitest';
import { AIM_STEPS, Button, NEUTRAL_INPUT, SUBPX, Simulation, SpellId, compileMap, copyState, emptyState, makeConfig, type InputFrame, type MapDef, type PlayerState, type SimEvent } from '@wiz/sim';
import { GameSounds } from '../src/audio/GameSounds.js';
import { MatchSounds, type RoundInfo } from '../src/audio/MatchSounds.js';
import type { HeldSound, SoundOut } from '../src/audio/SoundOut.js';
import { Volume } from '../src/audio/Volume.js';
import { allSoundFiles, soundFiles } from '../src/audio/bank.js';
import { hear, type Heard } from '../src/audio/hearing.js';
import { SOUNDS, type SoundId } from '../src/audio/sounds.js';
import { buildRenderView } from '../src/core/RenderView.js';

/** Notes down what it is told to play. */
class Notes implements SoundOut {
  played: { id: SoundId; heard: Heard; key?: string }[] = [];
  readonly cuts: string[] = [];
  held: ReadonlyMap<string, HeldSound> = new Map();
  play(id: SoundId, heard: Heard, key?: string): void {
    this.played.push({ id, heard, ...(key ? { key } : {}) });
  }
  cut(key: string): void {
    this.cuts.push(key);
  }
  hold(sounds: ReadonlyMap<string, HeldSound>): void {
    this.held = sounds;
  }
  count(id: SoundId): number {
    return this.played.filter((p) => p.id === id).length;
  }
  get holding(): string[] {
    return [...this.held.values()].map((h) => h.id);
  }
}

const FLAT: MapDef = { spawns: [{ x: 200 * SUBPX, y: 280 * SUBPX }], solids: [{ verts: [-200, 340, 1800, 340, 1800, 380, -200, 380].map((v) => v * SUBPX) }] };
const map = compileMap(FLAT), config = makeConfig();

/** A game with player 0 on this machine and player 1 elsewhere: events about what the latter does are held back, as they are online. */
function game() {
  const sim = new Simulation(map, { config }), prev = emptyState(), out = new Notes(), sounds = new GameSounds(out);
  sim.addPlayer(0);
  sim.addPlayer(1);
  let now = 0;
  const step = (ticks: number, inputs: Partial<Record<number, Partial<InputFrame>>> = {}, extra: readonly SimEvent[] = []): void => {
    for (let i = 0; i < ticks; i++) {
      for (const id of [0, 1]) sim.setInput(id, { ...NEUTRAL_INPUT, ...inputs[id] });
      copyState(sim.state, prev);
      const own = sim.step().filter((e) => e.player === 0 || !['cast', 'jump', 'dash', 'land'].includes(e.type));
      now += 1000 / 60;
      sounds.update(buildRenderView(map, config, [0], prev, sim.state, 1), [...own, ...(i === 0 ? extra : [])], now, { x: 200, y: 320 });
    }
  };
  /** To change something about a player directly. */
  const change = (id: number): PlayerState => sim.getPlayer(id) as PlayerState;
  const place = (id: number, x: number): void => {
    const p = change(id);
    p.x = x * SUBPX;
    p.spawnProtect = 0;
  };
  place(1, 700); // out of each other's way
  step(120); // everybody lands
  out.played = [];
  return { sim, out, sounds, step, place, change };
}

describe('sound files', () => {
  it('has one for every sound, and none that nothing plays', () => {
    const { files, unknown } = soundFiles(allSoundFiles());
    expect(unknown).toEqual([]);
    expect([...files.keys()].sort()).toEqual(Object.keys(SOUNDS).sort());
  });

  it('prefers recorded ones, and takes several of the same', () => {
    const { files, unknown } = soundFiles({
      '../sounds/generated/parry.wav': 'made', '../sounds/generated/dash.wav': 'dash',
      '../sounds/recorded/parry-2.mp3': 'b', '../sounds/recorded/parry-1.mp3': 'a', '../sounds/recorded/pary.mp3': 'oops',
    });
    expect(files.get('parry')).toEqual(['a', 'b']);
    expect(files.get('dash')).toEqual(['dash']);
    expect(unknown).toEqual(['../sounds/recorded/pary.mp3']);
  });
});

describe('hearing', () => {
  it('fades with distance and tells left from right', () => {
    expect(hear(0, 100)).toEqual({ gain: 1, pan: 0 });
    expect(hear(-700, 0).pan).toBeLessThan(-0.5);
    expect(hear(600, 0).gain).toBeGreaterThan(hear(1000, 0).gain);
    expect(hear(1600, 0).gain).toBe(0);
  });
});

describe('GameSounds', () => {
  it('plays jumps, dashes and landings once each, for everybody', () => {
    const { out, step } = game();
    for (const id of [0, 1]) {
      out.played = [];
      step(12, { [id]: { buttons: Button.Jump } });
      step(3);
      step(30, { [id]: { buttons: Button.Dash | Button.Right } });
      step(150);
      expect([out.count('jump'), out.count('dash'), out.count('land')], `player ${id}`).toEqual([1, 1, 1]);
    }
  });

  it('is quiet about what was there when it started', () => {
    const { out, step, sounds } = game();
    step(3, { 1: { buttons: Button.Cast1, aim: 0 } });
    expect(out.count('fireball-cast')).toBe(1);
    sounds.reset();
    step(5);
    expect(out.count('fireball-cast')).toBe(1);
  });

  it('plays a fireball leaving and going off, and stops the explosion if it was parried after all', () => {
    const { out, step, place } = game();
    place(0, 200);
    place(1, 420);
    step(1, { 1: { buttons: Button.Cast1, aim: AIM_STEPS / 2 } });
    step(60);
    expect([out.count('fireball-cast'), out.count('fireball-explode'), out.count('hit-taken'), out.count('hit-dealt')]).toEqual([1, 1, 1, 0]);
    const { key } = out.played.find((p) => p.id === 'fireball-explode')!, [, owner, shot] = key!.split(':').map(Number);
    step(1, {}, [{ tick: 0, type: 'parry', player: 0, other: owner!, value: shot!, x: 0, y: 0 }]);
    expect(out.cuts).toEqual([key]);
    expect(out.count('parry')).toBe(1);
  });

  it('plays a slash as the swing begins, not again as it flies off, and the stagger', () => {
    const { out, step, place } = game();
    place(0, 200);
    place(1, 270);
    step(2, { 0: { buttons: Button.Cast2, aim: 0 } });
    expect(out.count('slash')).toBe(1);
    step(40);
    expect([out.count('slash'), out.count('stagger'), out.count('hit-dealt')]).toEqual([1, 1, 1]);
  });

  it('holds a sound while somebody levitates, and none while the game stands still', () => {
    const { out, step, sounds, sim } = game();
    step(20, { 1: { buttons: Button.Jump } });
    step(20, { 1: { buttons: Button.Levitate } });
    expect(out.holding).toEqual(['levitate']);
    step(5); // no mana for a moment
    expect(out.holding).toEqual(['levitate']);
    step(8);
    expect(out.holding).toEqual([]);
    step(5, { 1: { buttons: Button.Levitate } });
    expect(out.holding).toEqual(['levitate']);
    sounds.update(buildRenderView(map, config, [0], sim.state, sim.state, 1), [], 1e6, { x: 0, y: 0 });
    sounds.update(buildRenderView(map, config, [0], sim.state, sim.state, 1), [], 1e6 + 300, { x: 0, y: 0 });
    expect(out.holding).toEqual([]);
  });

  it('plays a slam on the way down and as it lands, instead of an ordinary landing', () => {
    const { out, step, change } = game();
    change(1).spell2 = SpellId.Slam;
    step(25, { 1: { buttons: Button.Jump } });
    step(1, { 1: { buttons: Button.Cast3 } });
    step(60);
    expect([out.count('slam-fall'), out.count('slam-land'), out.count('land')]).toEqual([1, 1, 0]);
  });

  it('holds the torrent, then plays its blast once', () => {
    const { out, step, change } = game();
    change(0).spell2 = SpellId.ArcaneTorrent;
    step(30, { 0: { buttons: Button.Cast3 } });
    expect(out.holding).toEqual(['torrent']);
    step(200, { 0: { buttons: Button.Cast3 } });
    step(60);
    expect([out.count('torrent-charge'), out.count('torrent-blast'), out.holding.length]).toEqual([1, 1, 0]);
  });
});

describe('MatchSounds', () => {
  it('begins a round, and ends it differently for the winners', () => {
    const out = new Notes(), m = new MatchSounds(out);
    const info = (playing: boolean, winnerSide: number | null): RoundInfo => ({
      playing, playerId: 0, roster: [{ id: 0, side: 1 }] as unknown as RoundInfo['roster'],
      result: winnerSide === null ? null : { winner: null, winnerSide, next: 'round', standings: [] },
    });
    for (const i of [info(true, null), info(true, null), info(false, 1), info(false, 1), info(true, null), info(false, 0)]) m.update(i);
    expect(out.played.map((p) => p.id)).toEqual(['round-start', 'round-won', 'round-start', 'round-over']);
  });
});

describe('Volume', () => {
  it('is remembered, kept within bounds, and told to whoever asked', () => {
    const saved = new Map<string, string>(), store = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) };
    const v = new Volume(store), heard: number[] = [], stop = v.onChange((x) => heard.push(x));
    v.set(-0.1);
    v.set(0.4);
    stop();
    v.set(3);
    expect(heard).toEqual([0, 0.4]);
    expect(new Volume(store).value).toBe(1);
    saved.set('wiz.volume', 'loud');
    expect(new Volume(store).value).toBe(0.5);
  });
});
