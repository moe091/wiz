import { isAlive, isTarget, sideOf, strike } from './combat.js';
import { spendMana, type StepContext } from './context.js';
import { FIELD_SHAPES } from './fieldShapes.js';
import { shapeOverlapsBox } from './geometry.js';
import { Button } from './input.js';
import { SPELL_SLOTS, isChannel, type ChannelKind, type SpellDef } from './spells.js';
import type { FieldState, PlayerState } from './state.js';

/*
 * Fields: spells that are there for a time. The state only says where one
 * is, which way it points and since when; its shape at any moment
 * follows from that, so client and server always agree on it.
 *
 * They act on where players are now, never where they were (no rewind):
 * everybody sees a field where it is, and gets out of it on their own screen.
 *
 * So far there are channeled ones. They grow from one end and hurt whoever
 * is in them at every pulse, the more the longer they stay, for as long as
 * their caster holds the button and does nothing else. Some, kept up long
 * enough, go off in a blast a moment after the caster lets go. What shape one
 * has, and whether it moves, is up to its kind (fieldShapes.ts): a cone where
 * the pointer was, or a beam from the caster that follows it.
 */

/** What moves a player. Pressing any of it ends a channel; what was held already when it began is ignored. */
export const MOVEMENT = Button.Left | Button.Right | Button.Up | Button.Down | Button.Jump | Button.Levitate | Button.Dash;

/** Stable key for a field (rendering). */
export const fieldKey = (f: Readonly<FieldState>): string => `${f.owner}:${f.startTick}`;

/** A field stays for this long after its blast, so that clients see it went off even if the news is late. */
const LINGER_TICKS = 10;

const isKeptUp = (f: Readonly<FieldState>): boolean => f.burstTick < 0;

/** What this player is channeling, if anything. One about to go off no longer needs them. */
export const channelOf = (ctx: StepContext, p: Readonly<PlayerState>): FieldState | undefined => ctx.state.fields.find((f) => f.owner === p.id && isKeptUp(f));

/** Calls a channel off, without a blast. Does nothing if there is none. */
export function endChannel(ctx: StepContext, p: Readonly<PlayerState>): void {
  const channel = channelOf(ctx, p);
  if (channel) ctx.state.fields = ctx.state.fields.filter((f) => f !== channel);
}

/**
 * Whether a channel goes on, by what its caster presses. Runs before they
 * move. Returns the buttons left for moving. Letting go comes before anything
 * else: people start to run in the same moment, and still get their blast.
 */
export function keepChannel(ctx: StepContext, p: Readonly<PlayerState>, pressed: number): number {
  const f = channelOf(ctx, p), def = f && ctx.spellOf(p, f.spell);
  if (!f || !def) return p.buttons;
  if (p.buttons & SPELL_SLOTS[f.slot]!.button) {
    if (!(pressed & MOVEMENT)) return p.buttons & ~MOVEMENT;
    endChannel(ctx, p);
  } else if (!finish(ctx, f, def)) {
    endChannel(ctx, p);
  }
  return p.buttons;
}

/** Sets off the blast, if there is to be one. Returns whether there is. */
function finish(ctx: StepContext, f: FieldState, def: SpellDef): boolean {
  if (def.burstAfterTicks === 0 || ctx.tick - f.startTick < def.burstAfterTicks) return false;
  f.burstTick = ctx.tick + def.burstDelayTicks;
  return true;
}

/** Cast behaviour (casting.ts). Paid for up to its first pulse. */
export function beginChannel(ctx: StepContext, p: PlayerState, slot: number, spell: number, def: SpellDef): void {
  // Buttons held by now have to be let go before they cast anything again: other spells would end this one at once.
  SPELL_SLOTS.forEach((s, i) => {
    if (p.buttons & s.button) p.castLock |= 1 << i;
  });
  const f: FieldState = { owner: p.id, startTick: ctx.tick, slot, spell, x: 0, y: 0, dirX: 0, dirY: 0, length: def.fieldLength, angle: 0, turn: 0, burstTick: -1, streaks: [] };
  FIELD_SHAPES[def.kind as ChannelKind].place(ctx, p, f, def);
  ctx.state.fields.push(f);
}

/** Runs after casting, when everybody is where they will be at the end of the tick. */
export function updateFields(ctx: StepContext): void {
  if (ctx.state.fields.length === 0) return;
  ctx.state.fields = ctx.state.fields.filter((f) => {
    const p = ctx.state.players.find((q) => q.id === f.owner), def = ctx.spellOf(p, f.spell);
    return p !== undefined && def !== undefined && isChannel(def.kind) && isAlive(p) && (isKeptUp(f) ? channel(ctx, p, f, def) : burst(ctx, f, def));
  });
}

/** One tick of a channel. Returns false when it is over. */
function channel(ctx: StepContext, p: PlayerState, f: FieldState, def: SpellDef): boolean {
  const age = ctx.tick - f.startTick;
  if (age > 0) FIELD_SHAPES[def.kind as ChannelKind].follow?.(ctx, p, f, def);
  if (age === 0 || age % def.pulseTicks !== 0) return true;
  pulse(ctx, f, def);
  if (age + def.pulseTicks > def.channelTicks || p.mana < def.manaCost) return finish(ctx, f, def);
  spendMana(ctx.statsOf(p), p, def.manaCost); // for the next one
  return true;
}

/** Waits for its moment, then hits everybody in it at once, away from its tip. Returns false when it is over. */
function burst(ctx: StepContext, f: FieldState, def: SpellDef): boolean {
  if (ctx.tick === f.burstTick) {
    const { width, height } = ctx.cfg, blast = { ...def, directDamage: def.splashDamage, directKnockback: def.splashKnockback };
    for (const p of inside(ctx, f, def)) strike(ctx, p, blast, f.owner, p.x + (width >> 1) - f.x, p.y + (height >> 1) - f.y);
  }
  return ctx.tick < f.burstTick + LINGER_TICKS;
}

/** Hurts everybody in it, more with every pulse in a row. */
function pulse(ctx: StepContext, f: FieldState, def: SpellDef): void {
  const streaks: number[] = [];
  for (const p of inside(ctx, f, def)) {
    const before = streakOf(f, p.id);
    streaks.push(p.id, Math.min(before + 1, def.rampSteps));
    strike(ctx, p, { ...def, directDamage: def.directDamage + before * def.rampDamage }, f.owner, f.dirX, f.dirY);
  }
  f.streaks = streaks;
}

function streakOf(f: Readonly<FieldState>, id: number): number {
  for (let i = 0; i < f.streaks.length; i += 2) if (f.streaks[i] === id) return f.streaks[i + 1]!;
  return 0;
}

/** Opponents touching it: whoever sees themself in it is. */
function inside(ctx: StepContext, f: FieldState, def: SpellDef): PlayerState[] {
  const { width, height } = ctx.cfg, side = sideOf(ctx, f.owner), shape = FIELD_SHAPES[def.kind as ChannelKind].outline(f, def, ctx.tick - f.startTick);
  return ctx.state.players.filter((p) => isTarget(p, f.owner, side) && shapeOverlapsBox(shape, f.x, f.y, p.x, p.y, p.x + width, p.y + height));
}
