import { updateCasting } from './casting.js';
import { isAlive, kill, recordHistory, updateLife, updateProjectiles } from './combat.js';
import { makeConfig, type ConfigOverrides, type SimConfig } from './config.js';
import type { SimEvent } from './events.js';
import { assertInt } from './fixed.js';
import { hashInt32 } from './hash.js';
import { sanitizeInput, type InputFrame } from './input.js';
import { compileMap, pathOffset, type CompiledMap, type MapDef, type SpawnDef } from './map.js';
import { emit, type StepContext } from './context.js';
import { updateFields } from './fields.js';
import { updateSlams } from './motions/slam.js';
import { moveAxis, updatePlayer } from './player.js';
import { firstShrine, updateShrine } from './shrines.js';
import { addSpells, normalizeLoadout, type Loadout } from './spells.js';
import { updateStrokes } from './strokes.js';
import { expireStatuses } from './statuses.js';
import { normalizeBuild, spellOf, spellsGiven, statsOf, whenHurt, type Build } from './upgrades.js';
import { NO_SIDE, createPlayer, emptyState, isAlly, readState, writeState, type PlayerState, type SimState } from './state.js';
import { NO_ONE_WAY, Collider } from './world.js';

export interface SimulationOptions {
  readonly seed?: number;
  readonly config?: ConfigOverrides;
}

export const MAX_PLAYER_ID = 255;
export const MAX_SIDES = 16;

export interface PlayerOptions {
  /** Spells to equip, by slot. Default: the config's. Those that their upgrades give go in the next free slots. */
  readonly loadout?: Loadout;
  /** 0 to MAX_SIDES - 1; default: nobody's ally. */
  readonly side?: number;
  /** Default: none. */
  readonly upgrades?: Build;
}

/**
 * Deterministic simulation. Given the same map, config, starting snapshot
 * and per-tick inputs, every peer produces bit-identical states.
 *
 * Rollback lives outside: callers keep snapshots and call restore() then
 * step() again. The core never rewinds by itself, because server and client
 * need different policies for late inputs.
 */
export class Simulation {
  readonly config: SimConfig;
  readonly map: CompiledMap;
  readonly collider: Collider;
  private st: SimState;
  private readonly events: SimEvent[] = [];
  private readonly ctx: StepContext;

  constructor(map: MapDef | CompiledMap, options: SimulationOptions = {}) {
    this.config = makeConfig(options.config);
    this.map = 'staticCount' in map ? map : compileMap(map);
    this.collider = new Collider(this.map);
    const seed = options.seed ?? 1;
    assertInt('seed', seed);
    this.st = emptyState(seed | 0);
    this.st.shrine = firstShrine(this.config.rules, this.map, this.st);
    this.collider.setTick(0);
    this.ctx = {
      map: this.map, collider: this.collider, cfg: this.config.player, statsOf: (p) => statsOf(this.config, p),
      whenHurt: (p) => whenHurt(this.config, p), spellOf: (p, spell) => spellOf(this.config, p, spell), rules: this.config.rules,
      events: this.events, tick: 0, state: this.st,
    };
  }

  get tick(): number {
    return this.st.tick;
  }

  /** Live state. Treat as read-only; mutate only through the methods here. */
  get state(): Readonly<SimState> {
    return this.st;
  }

  getPlayer(id: number): Readonly<PlayerState> | undefined {
    return this.st.players.find((p) => p.id === id);
  }

  addPlayer(id: number, { loadout = this.config.loadout, side = NO_SIDE, upgrades = [] }: PlayerOptions = {}): Readonly<PlayerState> {
    assertInt('player id', id);
    assertInt('side', side);
    if (id < 0 || id > MAX_PLAYER_ID) throw new RangeError(`player id ${id} out of range`);
    if (side < NO_SIDE || side >= MAX_SIDES) throw new RangeError(`side ${side} out of range`);
    if (this.getPlayer(id)) throw new Error(`player ${id} already exists`);
    const spawn = this.startOf(id, side);
    const build = normalizeBuild(upgrades, this.config.upgrades.length), { maxMana, maxHp } = statsOf(this.config, { upgrades: build, statuses: [] });
    const spells = this.config.spells.length, equipped = addSpells(normalizeLoadout(loadout, spells), spellsGiven(this.config, build), spells);
    const p = createPlayer(id, spawn.x, spawn.y, maxMana, maxHp, equipped);
    p.side = side;
    p.upgrades = build;
    this.st.players.push(p);
    this.st.players.sort((a, b) => a.id - b.id);
    return p;
  }

  /** Beside their side in levels made for it, or else wherever. */
  private startOf(id: number, side: number): SpawnDef {
    const { spawns, starts } = this.map, group = side === NO_SIDE ? undefined : starts[side % starts.length];
    if (!group) return spawns[id % spawns.length]!;
    return group[this.st.players.filter((p) => isAlly(side, p)).length % group.length]!;
  }

  /** Their spells go with them. */
  removePlayer(id: number): void {
    this.st.players = this.st.players.filter((p) => p.id !== id);
    this.st.projectiles = this.st.projectiles.filter((q) => q.owner !== id);
    this.st.strokes = this.st.strokes.filter((k) => k.owner !== id);
    this.st.fields = this.st.fields.filter((f) => f.owner !== id);
  }

  /** Input used from the next step on, until changed. Values are sanitized. */
  setInput(id: number, input: InputFrame): void {
    const p = this.st.players.find((q) => q.id === id);
    if (!p) throw new Error(`no player ${id}`);
    const f = sanitizeInput(input);
    p.buttons = f.buttons;
    p.aim = f.aim;
    p.viewDelay = f.viewDelay;
    p.pointX = f.pointX;
    p.pointY = f.pointY;
  }

  /** Advances one tick. The returned array is reused by the next step. */
  step(): readonly SimEvent[] {
    const ctx = this.ctx;
    this.events.length = 0;
    this.collider.setTick(this.st.tick);
    ctx.tick = this.st.tick + 1;
    ctx.state = this.st;
    for (const p of this.st.players) expireStatuses(p, ctx.tick);
    movePlatforms(ctx, this.st);
    for (const p of this.st.players) {
      if (updateLife(ctx, p)) updatePlayer(ctx, p);
      else p.prevButtons = p.buttons;
    }
    updateSlams(ctx);
    for (const p of this.st.players) updateCasting(ctx, p);
    updateStrokes(ctx);
    updateFields(ctx);
    updateProjectiles(ctx);
    updateShrine(ctx);
    recordHistory(ctx);
    this.st.tick++;
    return this.events;
  }

  snapshot(): Int32Array {
    return writeState(this.st);
  }

  restore(snapshot: Int32Array): void {
    this.st = readState(snapshot);
    this.ctx.state = this.st;
    this.collider.setTick(this.st.tick);
  }

  hash(): number {
    return hashInt32(writeState(this.st));
  }
}

const tmp = { x: 0, y: 0 };

/**
 * Moves kinematic solids to their positions for the next tick, one axis at a
 * time: overlapped players are pushed (and crushed if they can't move),
 * players standing on the solid are carried.
 */
function movePlatforms(ctx: StepContext, st: SimState): void {
  const col = ctx.collider;
  for (let i = ctx.map.staticCount; i < col.solids.length; i++) {
    pathOffset(col.solids[i]!.path!, st.tick + 1, tmp);
    const ox = col.offsetX(i), oy = col.offsetY(i);
    const dx = tmp.x - ox, dy = tmp.y - oy;
    if (dx !== 0) {
      const oldTop = col.top(i);
      col.setOffset(i, ox + dx, oy);
      for (const p of st.players) if (isAlive(p)) pushOrCarry(ctx, p, i, 0, dx, oldTop);
    }
    if (dy !== 0) {
      const oldTop = col.top(i);
      col.setOffset(i, ox + dx, oy + dy);
      for (const p of st.players) if (isAlive(p)) pushOrCarry(ctx, p, i, 1, dy, oldTop);
    }
  }
}

function pushOrCarry(ctx: StepContext, p: PlayerState, i: number, axis: 0 | 1, d: number, oldTop: number): void {
  const col = ctx.collider;
  const { width, height } = ctx.cfg;
  if (col.overlapsSolid(i, p.x, p.y, p.x + width, p.y + height)) {
    // One-way solids only push what is standing on top of them, upward.
    if (col.solids[i]!.oneWay && !(axis === 1 && d < 0 && p.y + height <= oldTop)) return;
    // Smallest push that clears the solid. Shifting by d always clears it,
    // since the player was not overlapping before the solid moved.
    const s = d < 0 ? -1 : 1;
    let lo = 0, hi = d * s;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      const x = p.x + (axis === 0 ? mid * s : 0), y = p.y + (axis === 1 ? mid * s : 0);
      if (col.overlapsSolid(i, x, y, x + width, y + height)) lo = mid;
      else hi = mid;
    }
    const need = hi * s;
    if (moveAxis(ctx, p, axis, need, NO_ONE_WAY, i) !== need) {
      emit(ctx, 'crushed', p.id);
      kill(ctx, p, -1);
    }
  } else if (p.groundId === i) {
    moveAxis(ctx, p, axis, d, NO_ONE_WAY, i);
  }
}
