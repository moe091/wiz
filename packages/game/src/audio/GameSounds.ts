import { NO_SPELL, SPELL_SLOTS, SUBPX, SpellKind, StatusId, statusOf, type PlayerState, type SimEvent } from '@wiz/sim';
import type { PlayerPose, RenderView } from '../core/RenderView.js';
import { EVERYWHERE, hear, type Heard } from './hearing.js';
import type { HeldSound, SoundOut } from './SoundOut.js';
import { spellSounds, type SoundId } from './sounds.js';

/** Landing from a fall slower than this, as a part of the fastest, is silent: steps and slopes. */
const SOFT_LANDING = 0.35;
/** The same of the same player within this (ms) is a correction of our prediction, not a second one. */
const REPEAT_MS = 150;
/** A projectile this soon (ms) after its caster's swing belongs to it. */
const SWING_MS = 600;
/** The game stands still, as it does behind the results, when no tick has passed for so long (ms). */
const STILL_MS = 250;
/** Levitation comes and goes from tick to tick when mana runs out: gaps up to this (ms) aren't heard. */
const HOVER_MS = 160;
/** Casts are forgotten after this many ticks: longer than any projectile flies. */
const CAST_MEMORY = 1200;
/** Damage at which hits sound at their loudest. */
const HEAVY = 30;

/** What we need to know of a player as last seen, to tell what has just happened. */
type Before = Pick<PlayerState, 'dashTicks' | 'jumped' | 'grounded' | 'vy' | 'slamSlot' | 'slamTick'> & { readonly frozen: boolean; readonly staggered: number };

/**
 * Decides what is heard when. Like animation, it goes by the state shown and
 * how that changed since the last frame: events for casts, jumps and dashes
 * exist only for local players, state for everybody, and every sound then
 * comes from where its player is drawn. Only what no state tells (explosions,
 * parries, damage, deaths, shrines) comes from the de-duplicated events.
 */
export class GameSounds {
  private readonly before = new Map<number, Before>();
  /** When each player last made each sound (ms). */
  private readonly lastAt = new Map<string, number>();
  /** Casts heard, by caster, slot and tick, with that tick. */
  private readonly casts = new Map<string, number>();
  /** How far each channeled spell's blast has got. */
  private readonly blasts = new Map<string, 'gathering' | 'gone'>();
  private started = false;
  private tick = -1;
  private tickAt = 0;

  constructor(private readonly out: SoundOut) {}

  /** Another round or level: what is there when it begins has not just happened. */
  reset(): void {
    this.before.clear();
    this.lastAt.clear();
    this.casts.clear();
    this.blasts.clear();
    this.started = false;
    this.tick = -1;
    this.out.hold(new Map());
  }

  /** @param ear the middle of what is on screen (world px) */
  update(view: RenderView, events: readonly SimEvent[], now: number, ear: { readonly x: number; readonly y: number }): void {
    const at = (x: number, y: number): Heard => hear(x - ear.x, y - ear.y), held = new Map<string, HeldSound>();
    if (view.tick !== this.tick) {
      this.tick = view.tick;
      this.tickAt = now;
    }
    for (const [id, pose] of view.players) this.player(view, id, pose, now, at, held);
    for (const id of this.before.keys()) if (!view.players.has(id)) this.before.delete(id);
    this.castsOf(view, now, at);
    this.fields(view, at, held);
    for (const e of events) this.event(view, e, at);
    this.started = true;
    this.out.hold(now - this.tickAt < STILL_MS ? held : new Map());
  }

  private player(view: RenderView, id: number, pose: PlayerPose, now: number, at: (x: number, y: number) => Heard, held: Map<string, HeldSound>): void {
    const p = pose.state, was = this.before.get(id), heard = at(...middle(view, pose));
    const is: Before = {
      dashTicks: p.dashTicks, jumped: p.jumped, grounded: p.grounded, vy: p.vy, slamSlot: p.slamSlot, slamTick: p.slamTick,
      frozen: statusOf(p, StatusId.Frozen) !== undefined, staggered: statusOf(p, StatusId.Staggered)?.until ?? -1,
    };
    if (p.slamSlot >= 0 && was) this.before.set(id, { ...is, slamTick: was.slamTick }); // until they have landed
    else this.before.set(id, is);
    if (p.respawnTicks > 0) return;
    const hover = `${id}:hover`;
    if (p.levitating !== 0) this.lastAt.set(hover, now);
    if (!p.grounded && now - (this.lastAt.get(hover) ?? -Infinity) < HOVER_MS) held.set(`levitate:${id}`, { id: 'levitate', ...heard });
    if (!was) return;

    const play = (sound: SoundId | undefined, loudness = 1): void => {
      if (sound && this.isFresh(`${id}:${sound}`, now, REPEAT_MS)) this.out.play(sound, louder(heard, loudness));
    };
    if (p.dashTicks > 0 && was.dashTicks === 0) play('dash');
    if (p.jumped && !was.jumped) play('jump');
    const slam = spellSounds(slamOf(view, p));
    if (p.slamSlot >= 0 && was.slamSlot < 0) play(slam.fall);
    if (p.slamSlot < 0 && p.slamTick !== was.slamTick && p.slamTick >= 0) play(slam.land);
    else if (p.grounded && !was.grounded) {
      const speed = was.vy / view.statsOf(p).maxFallSpeed;
      if (speed > SOFT_LANDING) play('land', Math.min(1, speed));
    }
    if (is.frozen && !was.frozen) play('freeze');
    if (is.staggered > was.staggered) play('stagger');
  }

  private castsOf(view: RenderView, now: number, at: (x: number, y: number) => Heard): void {
    // A spell with a wind-up is heard as that begins: at its end it would seem to lag behind the button.
    for (const { owner, spell } of view.windUps) {
      const pose = view.players.get(owner), { cast } = spellSounds(spell);
      if (pose && cast && this.isFresh(`${owner}:swing`, now, SWING_MS)) this.out.play(cast, at(...middle(view, pose)));
    }
    for (const { state: q, def, x, y } of view.projectiles) {
      const key = `${q.owner}:${q.spawnTick}:${q.slot}`;
      if (this.casts.has(key)) continue;
      this.casts.set(key, q.spawnTick);
      const { cast } = spellSounds(q.spell);
      if (!this.started || !cast) continue;
      if (def && def.castTicks > 0 && !this.isFresh(`${q.owner}:swing`, now, SWING_MS)) continue;
      this.out.play(cast, at(x, y));
    }
    for (const [key, tick] of this.casts) if (tick < view.tick - CAST_MEMORY) this.casts.delete(key);
  }

  private fields(view: RenderView, at: (x: number, y: number) => Heard, held: Map<string, HeldSound>): void {
    for (const f of view.fields) {
      const { loop, charge, blast } = spellSounds(f.spell), heard = at(f.x, f.y), stage = this.blasts.get(f.key);
      if (f.burstIn === null) {
        if (loop) held.set(`field:${f.key}`, { id: loop, ...heard });
      } else if (f.burstIn > 0) {
        if (!stage && charge) this.out.play(charge, heard);
        if (!stage) this.blasts.set(f.key, 'gathering');
      } else if (stage !== 'gone') {
        if (blast) this.out.play(blast, heard);
        this.blasts.set(f.key, 'gone');
      }
    }
    if (this.blasts.size === 0) return;
    const there = new Set(view.fields.map((f) => f.key));
    for (const key of this.blasts.keys()) if (!there.has(key)) this.blasts.delete(key);
  }

  private event(view: RenderView, e: SimEvent, at: (x: number, y: number) => Heard): void {
    const { localPlayerIds: mine } = view, heard = at(e.x / SUBPX, e.y / SUBPX);
    switch (e.type) {
      case 'explode': {
        const { explode } = spellSounds(e.other);
        if (explode) this.out.play(explode, heard, shotKey(e.player, e.value));
        break;
      }
      case 'parry':
        this.out.cut(shotKey(e.other, e.value)); // we may have shown it explode: see EffectsRenderer
        this.out.play('parry', heard);
        break;
      case 'hit': {
        const loudness = 0.55 + 0.45 * Math.min(1, e.value / HEAVY);
        if (mine.includes(e.player)) this.out.play('hit-taken', louder(EVERYWHERE, loudness));
        else if (mine.includes(e.other)) this.out.play('hit-dealt', louder(EVERYWHERE, loudness));
        break;
      }
      case 'blocked':
        if (mine.includes(e.player) || mine.includes(e.other)) this.out.play('blocked', EVERYWHERE);
        break;
      case 'death': {
        const pose = view.players.get(e.player);
        if (pose) this.out.play('death', mine.includes(e.player) ? EVERYWHERE : at(...middle(view, pose)));
        if (mine.includes(e.other) && !mine.includes(e.player)) this.out.play('kill', EVERYWHERE);
        break;
      }
      case 'respawn':
        if (mine.includes(e.player)) this.out.play('respawn', EVERYWHERE);
        break;
      case 'shrineOpen':
        this.out.play('shrine-open', EVERYWHERE);
        break;
      case 'shrineClaim':
        this.out.play(mine.some((id) => view.players.get(id)?.state.side === e.other) ? 'shrine-claim' : 'shrine-lost', EVERYWHERE);
        break;
      default: // from state
        break;
    }
  }

  /** Whether this hasn't happened within the last `ms`; if so, it has now. */
  private isFresh(key: string, now: number, ms: number): boolean {
    if (now - (this.lastAt.get(key) ?? -Infinity) < ms) return false;
    this.lastAt.set(key, now);
    return true;
  }
}

/** By caster and shotId. */
const shotKey = (owner: number, shot: number): string => `shot:${owner}:${shot}`;

const louder = (heard: Heard, by: number): Heard => ({ ...heard, gain: heard.gain * by });

/** The slam this player has equipped, or NO_SPELL. */
const slamOf = (view: RenderView, p: Readonly<PlayerState>): number =>
  SPELL_SLOTS.map((s) => p[s.spell]).find((spell) => view.spells[spell]?.kind === SpellKind.Slam) ?? NO_SPELL;

function middle(view: RenderView, pose: PlayerPose): [x: number, y: number] {
  return [pose.x + view.playerConfig.width / SUBPX / 2, pose.y + view.playerConfig.height / SUBPX / 2];
}
