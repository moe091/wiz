import { describe, expect, it } from 'vitest';
import { AIM_STEPS, FIREBALL, createPlayer, makeConfig, type PlayerState } from '@wiz/sim';
import atlas from '../public/assets/characters/player.json';
import { CHARACTERS } from '../src/render/anim/characters.js';
import { CAST_POSE_TICKS, PLAYER_ANIMS, aimFacing, isCasting, pickPlayerLook } from '../src/render/anim/playerAnim.js';

const cfg = makeConfig();
const spells = cfg.spells;
const player = (over: Partial<PlayerState> = {}): PlayerState => ({ ...createPlayer(0, 0, 0, cfg.player.maxMana, cfg.player.maxHp, cfg.loadout), grounded: 1, ...over });
const first = (over: Partial<PlayerState>): string => pickPlayerLook(player(over), cfg.player, spells).anims[0]!;

describe('pickPlayerLook', () => {
  it('picks from state: idle, run, rise, fall, levitate, dash', () => {
    expect(first({})).toBe('idle');
    expect(first({ vx: cfg.player.maxRunSpeed })).toBe('run');
    expect(first({ grounded: 0, vy: -100 })).toBe('rise');
    expect(first({ grounded: 0, vy: 100 })).toBe('fall');
    expect(first({ grounded: 0, levitating: 1 })).toBe('levitate');
    expect(first({ dashTicks: 5, vx: -cfg.player.dashSpeed })).toBe('dash');
  });

  it('always offers idle as the last resort', () => {
    for (const over of [{}, { grounded: 0 }, { levitating: 1, grounded: 0 }, { dashTicks: 3 }, { castSlot: 0 }]) {
      expect(pickPlayerLook(player(over), cfg.player, spells).anims.at(-1)).toBe('idle');
    }
  });

  it('dash faces its direction of travel; casting faces the spell', () => {
    expect(pickPlayerLook(player({ dashTicks: 5, vx: -10, facing: 1 }), cfg.player, spells).facing).toBe(-1);
    const casting = player({ cooldown0: FIREBALL.cooldownTicks, castAim: AIM_STEPS / 2, facing: 1, vx: cfg.player.maxRunSpeed });
    const look = pickPlayerLook(casting, cfg.player, spells);
    expect(look.anims.slice(0, 2)).toEqual(['cast', 'run']); // falls back to running when there's no cast art
    expect(look.facing).toBe(-1);
  });

  it('faces the aim while idle, the movement while running', () => {
    const left = AIM_STEPS / 2;
    expect(pickPlayerLook(player({ facing: 1, aim: left }), cfg.player, spells).facing).toBe(-1);
    expect(pickPlayerLook(player({ facing: -1, aim: 0 }), cfg.player, spells).facing).toBe(1);
    expect(pickPlayerLook(player({ facing: 1, aim: left, vx: cfg.player.maxRunSpeed }), cfg.player, spells).facing).toBe(1);
  });

  it('holds the cast pose briefly after a cast, then lets go', () => {
    expect(isCasting(player({ cooldown0: FIREBALL.cooldownTicks }), spells)).toBe(true);
    expect(isCasting(player({ cooldown0: FIREBALL.cooldownTicks - CAST_POSE_TICKS }), spells)).toBe(false);
    expect(isCasting(player({ castSlot: 0 }), spells)).toBe(true);
  });

  it('runs faster animation when running faster', () => {
    const slow = pickPlayerLook(player({ vx: cfg.player.maxRunSpeed >> 1 }), cfg.player, spells).speed;
    const fast = pickPlayerLook(player({ vx: cfg.player.maxRunSpeed }), cfg.player, spells).speed;
    expect(fast).toBeGreaterThan(slow);
  });

  it('aimFacing splits at straight up and down', () => {
    expect(aimFacing(0)).toBe(1);
    expect(aimFacing(AIM_STEPS / 2)).toBe(-1);
    expect(aimFacing(AIM_STEPS / 4 + 1)).toBe(-1); // just past straight down
    expect(aimFacing(-1)).toBe(1);
  });
});

describe('characters', () => {
  it('every clip of the player character exists in its packed atlas', () => {
    const def = CHARACTERS.find((c) => c.key === 'player')!;
    expect(atlas.meta.image).toBe(`${def.key}.png`);
    const frames = new Set(Object.keys(atlas.frames));
    for (const anim of PLAYER_ANIMS) {
      const clip = def.clips[anim];
      if (!clip) continue;
      const count = (atlas.meta.animations as Record<string, number>)[clip.from] ?? 0;
      const indices = clip.frames ?? Array.from({ length: count }, (_, i) => i);
      expect(indices.length, anim).toBeGreaterThan(0);
      for (const i of indices) expect(frames.has(`${clip.from}/${i}`), `${anim}: ${clip.from}/${i}`).toBe(true);
    }
    // Feet inside the frame.
    const source = Object.values(atlas.frames)[0]!.sourceSize;
    expect(def.feet.x).toBeLessThan(source.w);
    expect(def.feet.y).toBeLessThan(source.h);
  });
});
