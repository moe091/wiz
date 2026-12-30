import { isAlive, rewindFor } from './combat.js';
import { ONE, clamp, idiv } from './fixed.js';
import { emit, spendMana, type StepContext } from './context.js';
import { SPELL_SLOTS, SpellKind, asReleased, isChannel, takesCharge, type SpellDef } from './spells.js';
import type { PlayerState } from './state.js';
import { StatusId, endStatus, statusOf } from './statuses.js';
import { beginChannel, channelOf, endChannel } from './fields.js';
import { beginSlam } from './motions/slam.js';
import { beginStroke } from './strokes.js';
import { cosA, sinA } from './trig.js';

/*
 * From a held button to a spell going off: button -> slot -> the spell the
 * player has equipped there -> the behaviour for that spell's kind. Mana,
 * cooldowns and wind-up work the same for every spell.
 */

/** Makes a spell happen. The aim and view delay locked in for it are p.castAim and p.castView. */
type CastBehaviour = (ctx: StepContext, p: PlayerState, slot: number, spell: number, def: SpellDef) => void;

/** Drawn spells aren't here: they go their own way as soon as the button is pressed. */
type PressedKind = Exclude<SpellKind, typeof SpellKind.Drawn>;

const BEHAVIOURS: Readonly<Record<PressedKind, CastBehaviour>> = {
  [SpellKind.Projectile]: launchProjectile,
  [SpellKind.Slam]: beginSlam,
  [SpellKind.Channel]: beginChannel,
  [SpellKind.Beam]: beginChannel,
};

/** Whether a player is where they can cast a spell of this kind. */
const canCastHere = (p: Readonly<PlayerState>, def: SpellDef): boolean => def.kind !== SpellKind.Slam || (p.grounded === 0 && !statusOf(p, StatusId.Staggered));

/** Cooldowns, wind-ups and starting new casts. */
export function updateCasting(ctx: StepContext, p: PlayerState): void {
  if (!isAlive(p)) return;
  const channel = channelOf(ctx, p);
  // The cooldown of a channeled spell begins when it ends.
  SPELL_SLOTS.forEach((s, slot) => {
    if (p[s.cooldown] > 0 && slot !== channel?.slot) p[s.cooldown]--;
  });
  if (p.slamSlot >= 0) return; // busy
  if (p.castSlot >= 0) {
    if (--p.castTicks <= 0) {
      release(ctx, p, p.castSlot);
      p.castSlot = -1;
    }
    return;
  }
  for (let slot = 0; slot < SPELL_SLOTS.length; slot++) {
    const s = SPELL_SLOTS[slot]!;
    const def = ctx.spellOf(p, p[s.spell]); // undefined: nothing equipped
    if (!def || !(p.buttons & s.button) || p[s.cooldown] > 0 || p.mana < def.manaCost || !canCastHere(p, def)) continue;
    if (p.castLock & (1 << slot) && (channel || isChannel(def.kind))) continue; // held since before
    if (def.kind === SpellKind.Drawn) {
      beginStroke(ctx, p, slot);
      continue; // paid for once it is drawn; meanwhile the other slots work as usual
    }
    endChannel(ctx, p);
    spendMana(ctx.statsOf(p), p, def.manaCost);
    p[s.cooldown] = def.cooldownTicks;
    p.castAim = p.aim;
    p.castView = p.viewDelay;
    emit(ctx, 'cast', p.id, p[s.spell]);
    if (def.castTicks > 0) {
      p.castSlot = slot;
      p.castTicks = def.castTicks;
    } else {
      release(ctx, p, slot);
    }
    return; // one cast per tick
  }
}

/** The equipped spell goes off. */
function release(ctx: StepContext, p: PlayerState, slot: number): void {
  const s = SPELL_SLOTS[slot];
  if (!s) return;
  const spell = p[s.spell], def = ctx.spellOf(p, spell);
  if (def) BEHAVIOURS[def.kind as PressedKind](ctx, p, slot, spell, def); // makeConfig checked the kind
}

/** Faster when moving the way you aim, slower when moving away from it, within minSpeedPct..maxSpeedPct. */
function launchSpeed(def: SpellDef, p: Readonly<PlayerState>): number {
  const along = idiv(p.vx * cosA(p.castAim) + p.vy * sinA(p.castAim), ONE);
  return clamp(
    def.speed + idiv(along * def.inheritVelocityPct, 100),
    idiv(def.speed * def.minSpeedPct, 100),
    idiv(def.speed * def.maxSpeedPct, 100),
  );
}

/** The direction of one of the projectiles launched together: a fan around the aim. */
export const shotAngle = (aim: number, def: SpellDef, shot: number): number => aim + idiv((2 * shot - (def.count - 1)) * def.fanAngle, 2);

/** Whether a player would release this spell charged now. */
export const isCharged = (p: Readonly<PlayerState>, def: SpellDef): boolean => takesCharge(def) && statusOf(p, StatusId.Charged) !== undefined;

function launchProjectile(ctx: StepContext, p: PlayerState, slot: number, spell: number, plain: SpellDef): void {
  const { width, height } = ctx.cfg;
  const charged = isCharged(p, plain) ? 1 : 0, def = asReleased(plain, { charged })!;
  if (charged) endStatus(p, StatusId.Charged);
  const speed = launchSpeed(def, p);
  if (def.parries) p.parried = [];
  for (let shot = 0; shot < def.count; shot++) {
    const angle = shotAngle(p.castAim, def, shot);
    ctx.state.projectiles.push({
      owner: p.id,
      spawnTick: ctx.tick,
      slot,
      shot,
      spell,
      // From shoulder height, so level shots clear the ground for a while.
      x: p.x + (width >> 1),
      y: p.y + idiv(height, 3),
      vx: idiv(speed * cosA(angle), ONE),
      vy: idiv(speed * sinA(angle), ONE),
      age: 0,
      rewind: rewindFor(ctx, p.castView),
      charged,
      hits: [],
    });
  }
}
