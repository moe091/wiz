import {
  MAX_VIEW_DELAY, NEUTRAL_INPUT, ONE, PLAYER_FIELDS, SPELL_SLOTS, SUBPX, Simulation, SpellKind, TICK_RATE, copyState, cosA, emptyState, isCharged, pathOffset,
  projectileKey, readState, shotAngle, shotId, shotTick, sinA, spellOf, statsOf, strokeDrops, dropDelay, type CompiledMap, type InputFrame, type PlayerConfig, type PlayerState, type ProjectileState, type SimConfig,
  type SimEvent, type SimState, type SpellDef,
} from '@wiz/sim';
import { MAX_INPUT_BATCH, type Channel, type ClientMessage, type ServerMessage } from '@wiz/protocol';
import { EventQueue } from './EventQueue.js';
import {
  fieldPoses, interpolatePlayers, interpolateProjectiles, platformOffsets, shrineView, strokePoses, windUpPoses, type PlayerPose, type ProjectilePose, type RenderView,
} from './RenderView.js';
import type { Session } from './Session.js';
import { PlaybackClock } from './PlaybackClock.js';

/** The connection a session plays over, shared by every round. Implemented by LobbyClient. */
export interface ServerLink {
  readonly rttMs: number;
  readonly bytesIn: number;
  readonly bytesOut: number;
  /** Player names by id. */
  readonly names: ReadonlyMap<number, string>;
  /** Handles messages that have arrived, which may call the session's receive() or freeze(). */
  pump(now: number): void;
  send(m: ClientMessage, channel: Channel): void;
}

export interface SessionTuning {
  /** How early (ticks) we want our inputs to reach the server. More = safer against jitter, more latency. */
  readonly targetSlackTicks?: number;
  /** Past inputs repeated in every packet, to survive packet loss. */
  readonly inputRedundancy?: number;
}

export interface OnlineSessionOptions {
  readonly link: ServerLink;
  readonly playerId: number;
  readonly round: number;
  readonly mapId: string;
  readonly map: CompiledMap;
  readonly config: SimConfig;
  /** Jitter measured in the last round (NetStats.slackJitter), so this one starts with the right margin. */
  readonly knownJitter?: number;
  readonly tuning?: SessionTuning;
}

export interface NetStats {
  rttMs: number;
  /** Smoothed input earliness reported by the server (ticks). */
  slack: number;
  /** Smoothed deviation of that earliness: how jittery our path to the server is (ticks). */
  slackJitter: number;
  /** Slack we are aiming for: the configured minimum, raised to cover measured jitter. */
  targetSlack: number;
  /** Ticks our prediction runs ahead of the newest snapshot. */
  lead: number;
  clockScale: number;
  snapshots: number;
  /** Snapshots where our predicted state for that tick differed from the server's. */
  mispredictions: number;
  /** Size of the last visual correction applied, in px. */
  lastCorrectionPx: number;
  resyncs: number;
  /** Times we jumped ahead because our inputs kept arriving late. */
  skips: number;
  bytesIn: number;
  bytesOut: number;
  /** Ticks remote players are drawn behind the newest snapshot right now. */
  remoteDelay: number;
}

const HISTORY = 256;
const MAX_SNAPSHOTS = 64;
/** Snapshots in a row reporting late inputs before we skip ahead: more than a jitter spike, less than anyone notices. */
const LATE_LIMIT = 5;
const MAX_SKIP = 60;
/** Inputs later than this (ticks) are most likely a backlog clearing after the connection stalled, not a slower connection. */
const BACKLOG = 12;
/** How fast a backlog clears is measured over this many ticks. */
const BACKLOG_TREND = 45;
/** One that takes longer than this to clear (ticks), or doesn't, isn't worth waiting for: then the connection really is that slow. */
const BACKLOG_WAIT = 120;
/** Slack beyond what we aim for (ticks) from which we slow down more than anyone would like, to be done with it. */
const FAR_AHEAD = 12;
/** A projectile exploding again this close (units) to where we showed it is the same explosion, corrected. */
const SAME_BLAST = 64 * SUBPX;
/** Fields compared to detect a local misprediction. */
const CHECK_FIELDS = ['x', 'y', 'vx', 'vy', 'mana', 'dashTicks', 'grounded'] as const;

/**
 * One round of online play.
 *
 * - Our player is predicted: inputs apply to a local Simulation immediately
 *   and are sent (redundantly) to the server.
 * - Each snapshot is authoritative: restore it, then re-run our inputs from
 *   its tick up to the present. Visual corrections are smoothed out.
 * - The clock runs slightly fast or slow so our inputs reach the server
 *   targetSlackTicks ahead of when it needs them.
 * - Remote players are drawn from the snapshot buffer, interpolated, as
 *   little behind the newest snapshot as the link allows (PlaybackClock). Players pass through each
 *   other, so remote players never affect our prediction.
 */
export class OnlineSession implements Session {
  readonly round: number;
  readonly mapId: string;
  readonly map: CompiledMap;
  readonly localPlayerIds: readonly number[];
  clockScale = 1;
  readonly stats: NetStats = {
    rttMs: 0, slack: 0, slackJitter: 0, targetSlack: 0, lead: 0, clockScale: 1, snapshots: 0, mispredictions: 0, lastCorrectionPx: 0,
    resyncs: 0, skips: 0, bytesIn: 0, bytesOut: 0, remoteDelay: 0,
  };

  private readonly link: ServerLink;
  private readonly opts: Required<SessionTuning>;
  private readonly playerId: number;
  private readonly config: SimConfig;
  private frozen = false;
  private sim: Simulation | null = null;
  private readonly prev: SimState = emptyState();
  private readonly events = new EventQueue();

  /** Our inputs by tick (what we predicted with and what we resend). */
  private readonly inputs = new Map<number, InputFrame>();
  /** Our predicted player state at each tick, to compare with snapshots. */
  private readonly predicted = new Map<number, PlayerState>();
  private lastAuthTick = -1;
  private readonly snaps: SimState[] = [];
  /** Render clock for remote players. */
  private readonly playback = new PlaybackClock(1000 / TICK_RATE);
  /** Visual offset (px) being smoothed out after a correction. */
  private readonly correction = { x: 0, y: 0 };
  /**
   * Remote casts reach us late, so their projectiles first appear already
   * some way out. Each starts drawn at the caster and blends into its true
   * path: the offset (px) still being blended out, by projectile key.
   */
  private readonly castBlend = new Map<string, { x: number; y: number }>();

  /** Explosions shown, by caster and spawn tick of the projectile. */
  private readonly blasts = new Map<string, { tick: number; x: number; y: number }>();

  /** Parries shown, by caster and spawn tick of what was destroyed, and when. */
  private readonly parries = new Map<string, number>();

  private lastNow = -1;
  private slackSamples = 0;
  /** The first tick we predicted properly since the last resync: reports about earlier inputs say nothing about our timing now. */
  private slackFrom = 0;
  /** How late our inputs were, as (negative) slack, in every snapshot since they last weren't. */
  private readonly late: { readonly tick: number; readonly slack: number }[] = [];
  /** The newest snapshot, while catching up after a freeze. */
  private behind: Int32Array | null = null;

  constructor(options: OnlineSessionOptions) {
    this.link = options.link;
    this.playerId = options.playerId;
    this.localPlayerIds = [options.playerId];
    this.round = options.round;
    this.mapId = options.mapId;
    this.map = options.map;
    this.config = options.config;
    this.opts = { targetSlackTicks: 2, inputRedundancy: 8, ...options.tuning };
    if (this.opts.inputRedundancy < 1 || this.opts.inputRedundancy > MAX_INPUT_BATCH) {
      throw new RangeError(`inputRedundancy must be 1..${MAX_INPUT_BATCH}`);
    }
    this.stats.slackJitter = options.knownJitter ?? 0;
  }

  /** The first snapshot is in: there is something to draw and play. */
  get ready(): boolean {
    return this.sim !== null;
  }

  get playerConfig(): PlayerConfig {
    return this.config.player;
  }

  /** Tick of the newest snapshot. */
  get serverTick(): number {
    return Math.max(0, this.lastAuthTick);
  }

  /** The round is over: stop predicting and hold the picture still. */
  freeze(): void {
    this.frozen = true;
  }

  pump(now: number): void {
    this.link.pump(now);
    const dt = this.lastNow < 0 ? 0 : Math.max(0, now - this.lastNow);
    this.lastNow = now;
    this.stats.rttMs = this.link.rttMs;
    this.stats.bytesIn = this.link.bytesIn;
    this.stats.bytesOut = this.link.bytesOut;

    this.playback.advance(now, this.lastAuthTick);
    const decay = Math.pow(0.8, dt / (1000 / 60));
    this.correction.x *= decay;
    this.correction.y *= decay;
    for (const b of this.castBlend.values()) {
      b.x *= decay;
      b.y *= decay;
    }
  }

  tick(frames: readonly InputFrame[]): void {
    const sim = this.sim;
    if (!sim || this.frozen) return;
    const t = sim.tick;
    const src = frames[0] ?? NEUTRAL_INPUT;
    // How far in the past we see remote players right now: the server rewinds by this for our hits.
    const viewDelay = Math.max(0, Math.min(MAX_VIEW_DELAY, Math.round(t - this.playback.time)));
    const f: InputFrame = { ...src, viewDelay };
    this.inputs.set(t, f);
    this.stepPredicted(f);

    const n = Math.min(this.opts.inputRedundancy, t - this.lastAuthTick + 1, t + 1);
    const batch: InputFrame[] = [];
    for (let i = t - n + 1; i <= t; i++) batch.push(this.inputs.get(i) ?? NEUTRAL_INPUT);
    this.link.send({ type: 'input', round: this.round, firstTick: t - n + 1, frames: batch }, 'unreliable');

    this.inputs.delete(t - HISTORY);
    this.predicted.delete(t - HISTORY);
    this.stats.lead = sim.tick - this.lastAuthTick;
  }

  view(alpha: number): RenderView {
    if (this.frozen) alpha = 1;
    const sim = this.sim!;
    const cfg = this.playerConfig;
    const map = this.map;
    const isLocal = (id: number): boolean => id === this.playerId;
    const players = new Map<number, PlayerPose>();

    interpolatePlayers(this.prev, sim.state, alpha, cfg, players, isLocal);
    const me = players.get(this.playerId);
    if (me) players.set(this.playerId, { ...me, x: me.x + this.correction.x, y: me.y + this.correction.y });

    // Remote players, from the snapshot buffer.
    const [a, b, frac] = this.snapshotPair(this.playback.time);
    if (a && b) {
      interpolatePlayers(a, b, frac, cfg, players, (id) => !isLocal(id));
      this.alignRidersToPlatforms(players, sim.tick - 1 + alpha, a.tick + (b.tick - a.tick) * frac);
      this.stats.remoteDelay = this.lastAuthTick - (a.tick + (b.tick - a.tick) * frac);
    }

    // Projectiles are deterministic once launched, so all of them are drawn at the present, from prediction.
    const spells = this.config.spells;
    const projectiles: ProjectilePose[] = interpolateProjectiles(this.prev, sim.state, alpha, this.config).map((q) => {
      if (spells[q.state.spell]?.kind === SpellKind.Drawn) return q; // appears where it was drawn, not at the caster
      let b = this.castBlend.get(q.key);
      if (!b && q.state.owner !== this.playerId) {
        const caster = players.get(q.state.owner);
        b = caster
          ? { x: caster.x + cfg.width / SUBPX / 2 - q.x, y: caster.y + cfg.height / SUBPX / 3 - q.y }
          : { x: 0, y: 0 };
        this.castBlend.set(q.key, b);
      }
      return b ? { ...q, x: q.x + b.x, y: q.y + b.y } : q;
    });
    if (this.castBlend.size > projectiles.length * 2 + 16) {
      const live = new Set(projectiles.map((q) => q.key));
      for (const k of this.castBlend.keys()) if (!live.has(k)) this.castBlend.delete(k);
    }

    return {
      map, playerConfig: cfg, statsOf: (p) => statsOf(this.config, p), spellOf: (p, spell) => spellOf(this.config, p, spell), spells, localPlayerIds: this.localPlayerIds, tick: sim.tick, players,
      solidOffsets: platformOffsets(map, sim.tick, alpha), projectiles,
      strokes: strokePoses(this.prev, sim.state, alpha, this.config), windUps: windUpPoses(sim.state, alpha, this.config), fields: fieldPoses(this.prev, sim.state, alpha, this.config), names: this.link.names,
      shrine: shrineView(map, this.config, this.snaps.at(-1)),
    };
  }

  drainEvents(): SimEvent[] {
    return this.events.drain();
  }

  dispose(): void {
    this.freeze(); // the connection isn't ours to close
  }

  /**
   * Takes a snapshot of this round.
   * @param backlog one of many that piled up while nothing ran: only noted, until catchUp()
   */
  receive(m: Extract<ServerMessage, { type: 'snapshot' }>, backlog = false): void {
    if (this.frozen && this.sim) return; // only the first one matters then, to have something to show
    if (m.tick <= this.lastAuthTick) return; // stale or duplicate
    let state: SimState;
    try {
      state = readState(m.state);
    } catch {
      return;
    }
    this.stats.snapshots++;
    const before = this.snaps.at(-1);
    if (before) this.events.push([...lifeEvents(before, state, this.config.player), ...shrineEvents(before, state)]);
    this.snaps.push(state);
    if (this.snaps.length > MAX_SNAPSHOTS) this.snaps.shift();

    if (backlog && this.sim) {
      this.lastAuthTick = m.tick;
      this.behind = m.state;
      return;
    }
    if (before) {
      this.showParries(before, state);
      this.showMissedBlasts(before, state);
    }

    if (m.inputAck < this.slackFrom || m.inputSlack >= 0) this.late.length = 0;
    else this.late.push({ tick: m.tick, slack: m.inputSlack });
    if (m.inputAck < this.slackFrom) {
      this.stats.slack = this.stats.targetSlack; // no news yet: no reason to adjust
    } else if (this.inBacklog) {
      // Old inputs, held up by a stall: neither our timing nor jitter.
    } else if (this.slackSamples++ === 0) {
      this.stats.slack = m.inputSlack;
    } else {
      this.stats.slackJitter = this.stats.slackJitter * 0.95 + Math.abs(m.inputSlack - this.stats.slack) * 0.05;
      this.stats.slack = this.stats.slack * 0.9 + m.inputSlack * 0.1;
    }
    // Jittery links need more margin, or inputs arrive late and the server has to guess.
    this.stats.targetSlack = Math.max(this.opts.targetSlackTicks, Math.ceil(1 + this.stats.slackJitter * 3));

    if (!this.sim) {
      this.sim = new Simulation(this.map, { config: this.config });
      this.lastAuthTick = m.tick;
      this.resync(m.state);
      this.playback.reset(m.tick);
      return;
    }

    this.checkPrediction(state, m.tick);
    this.lastAuthTick = m.tick;

    if (this.sim.tick <= m.tick) {
      // We fell behind the server (hitch, tab in background): jump ahead again.
      this.stats.resyncs++;
      this.resync(m.state);
    } else {
      this.reconcile(m.state);
      this.skipAheadIfLate();
    }

    // Nudge our clock so inputs arrive targetSlackTicks early.
    const slackErr = this.stats.targetSlack - this.stats.slack;
    this.clockScale = 1 + Math.max(slackErr < -FAR_AHEAD ? -0.25 : -0.1, Math.min(0.1, slackErr * 0.02));
    this.stats.clockScale = this.clockScale;
  }

  /**
   * After a freeze (loading, a hidden tab): start again from the newest
   * snapshot. Working through the backlog one by one instead would leave us
   * with hardly any lead, and our next inputs late.
   */
  catchUp(): void {
    if (!this.behind || this.frozen) return;
    this.stats.resyncs++;
    this.resync(this.behind);
    this.playback.reset(this.lastAuthTick);
    this.behind = null;
  }

  /** Counts a misprediction when our predicted local state at `tick` differs from the server's. */
  private checkPrediction(auth: SimState, tick: number): void {
    const mine = this.predicted.get(tick);
    const theirs = auth.players.find((p) => p.id === this.playerId);
    if (mine && theirs && CHECK_FIELDS.some((f) => mine[f] !== theirs[f])) this.stats.mispredictions++;
  }

  /** Restore the authoritative state and replay our inputs up to the present. */
  private reconcile(snapshot: Int32Array): void {
    const sim = this.sim!;
    const before = this.localPx();
    const target = sim.tick;
    sim.restore(snapshot);
    while (sim.tick < target) this.stepPredicted(this.inputs.get(sim.tick) ?? this.lastInputBefore(sim.tick));
    const after = this.localPx();
    if (before && after) {
      const dx = before.x - after.x, dy = before.y - after.y;
      this.stats.lastCorrectionPx = Math.hypot(dx, dy);
      // Teleports (respawn) snap; small errors are smoothed out over a few frames.
      if (this.stats.lastCorrectionPx < 64) {
        this.correction.x += dx;
        this.correction.y += dy;
      } else {
        this.correction.x = this.correction.y = 0;
      }
    }
  }

  /** Start predicting from `snapshot`, far enough ahead that our inputs reach the server in time. */
  private resync(snapshot: Int32Array): void {
    const sim = this.sim!;
    sim.restore(snapshot);
    copyState(sim.state, this.prev);
    this.correction.x = this.correction.y = 0;
    // The snapshot took one trip to get here and our input takes another to get back.
    const roundTripTicks = Math.ceil(this.link.rttMs * (TICK_RATE / 1000));
    const lead = roundTripTicks + Math.max(this.opts.targetSlackTicks, this.stats.targetSlack) + 1;
    this.predictAhead(lead);
  }

  /** Runs `ticks` extra ticks at once, to be that much further ahead of the server from now on. */
  private predictAhead(ticks: number): void {
    const sim = this.sim!;
    for (let i = 0; i < ticks; i++) {
      // Ticks we never sent anything for: the server repeats our last input, so expect the same.
      const f = this.inputs.get(sim.tick) ?? this.lastInputBefore(sim.tick);
      this.inputs.set(sim.tick, f);
      this.stepPredicted(f);
    }
    this.slackFrom = sim.tick;
    this.slackSamples = 0;
    this.late.length = 0;
  }

  /**
   * When our inputs keep arriving late (the connection got slower, or we
   * lost time to small hitches), jump ahead by as much as we are short.
   * Speeding up the clock would take a second or more, and every input until
   * then would be mispredicted.
   *
   * Not after a stall, when what was held up arrives late but ever less so:
   * soon it is in time again, and having jumped would leave us far ahead.
   */
  private skipAheadIfLate(): void {
    const { late } = this;
    let recent = late;
    if (this.inBacklog) {
      const now = late.at(-1)!;
      recent = late.filter((l) => l.tick >= now.tick - BACKLOG_TREND);
      const gained = now.slack - recent[0]!.slack;
      if (now.tick - late[0]!.tick < BACKLOG_TREND || -now.slack * BACKLOG_TREND <= gained * BACKLOG_WAIT) return;
    }
    if (recent.length < LATE_LIMIT) return;
    const short = this.stats.targetSlack - Math.max(...recent.map((l) => l.slack));
    this.predictAhead(Math.min(short, MAX_SKIP));
    this.stats.skips++;
  }

  /** Our inputs are, or have been since they last arrived in time, so late that it must be a stall. */
  private get inBacklog(): boolean {
    return this.late.some((l) => l.slack < -BACKLOG);
  }

  private stepPredicted(f: InputFrame): void {
    const sim = this.sim!;
    if (sim.getPlayer(this.playerId)) sim.setInput(this.playerId, f);
    copyState(sim.state, this.prev);
    const events = sim.step();
    // Trust prediction for our own movement and casts. Explosions are exact on terrain and a good guess on
    // players; see showMissedBlasts for when it was wrong. Damage, deaths, respawns and shrines come from snapshots.
    this.events.push(events.filter((e) => {
      if (e.type === 'explode') return (e.player === this.playerId || shotTick(e.value) <= this.lastAuthTick) && this.isNewBlast(e);
      if (e.type === 'parry') return e.player === this.playerId && this.isNewParry(e); // the others': showParries
      return e.player === this.playerId && e.type !== 'hit' && e.type !== 'blocked' && e.type !== 'death' && e.type !== 'respawn' && e.type !== 'shrineHelp';
    }));
    this.events.prune(sim.tick);
    for (const [k, b] of this.blasts) if (b.tick < sim.tick - HISTORY) this.blasts.delete(k);
    for (const [k, tick] of this.parries) if (tick < sim.tick - HISTORY) this.parries.delete(k);
    const me = sim.getPlayer(this.playerId);
    if (me) {
      const copy = {} as PlayerState;
      for (const k of PLAYER_FIELDS) copy[k] = me[k];
      this.predicted.set(sim.tick, copy);
    }
  }

  /**
   * Every snapshot re-runs our guess of where the others are, so a projectile
   * may hit someone a little earlier or later each time. Show that once,
   * unless it turns out to have flown on and exploded somewhere else.
   */
  private isNewBlast(e: SimEvent): boolean {
    const key = `${e.player}:${e.value}`, shown = this.blasts.get(key);
    if (shown && Math.hypot(e.x - shown.x, e.y - shown.y) < SAME_BLAST) return false;
    this.blasts.set(key, { tick: e.tick, x: e.x, y: e.y });
    return true;
  }

  private isNewParry(e: SimEvent): boolean {
    const key = `${e.other}:${e.value}`, isNew = !this.parries.has(key);
    this.parries.set(key, e.tick);
    return isNew;
  }

  /**
   * Parries that happened on the server between two snapshots, unless we
   * predicted them. Told at once, not when their caster is drawn doing it: we
   * may be showing the explosion that never was, and this is what ends it.
   */
  private showParries(a: SimState, b: SimState): void {
    const { width, height } = this.config.player;
    for (const p of b.players) {
      const old = a.players.find((q) => q.id === p.id)?.parried ?? [];
      const known = new Set(old.map((owner, i) => `${owner}:${old[i + 1]}`));
      for (let i = 0; i < p.parried.length; i += 2) {
        const owner = p.parried[i]!, shot = p.parried[i + 1]!;
        if (known.has(`${owner}:${shot}`)) continue;
        const q = a.projectiles.find((x) => x.owner === owner && shotId(x) === shot), at = q ?? { x: p.x + (width >> 1), y: p.y + (height >> 1) };
        const e: SimEvent = { tick: b.tick, type: 'parry', player: p.id, other: owner, value: shot, x: at.x, y: at.y };
        if (this.isNewParry(e)) this.events.push([e]);
      }
    }
  }

  /** Explosions that happened on the server between two snapshots without us predicting them there. */
  private showMissedBlasts(a: SimState, b: SimState): void {
    const gap = b.tick - a.tick;
    type Shot = Pick<ProjectileState, 'owner' | 'spawnTick' | 'slot' | 'shot' | 'spell' | 'charged'>;
    const defOf = (owner: number, spell: number): SpellDef | undefined => spellOf(this.config, b.players.find((p) => p.id === owner), spell);
    const show = (q: Shot, x: number, y: number): void => {
      const e: SimEvent = { tick: b.tick, type: 'explode', player: q.owner, other: q.spell, value: shotId(q), x: Math.round(x), y: Math.round(y), ...(q.charged ? { charged: true } : {}) };
      if (this.isNewBlast(e)) this.events.push([e]);
    };
    const inFlight = new Set(b.projectiles.map(projectileKey));
    // Destroyed by a spell that parries: gone without exploding.
    const cut = new Set(b.players.flatMap(({ parried }) => parried.flatMap((owner, i) => (i % 2 === 0 ? `${owner}:${parried[i + 1]}` : []))));
    const flying = (q: Shot): boolean => inFlight.has(projectileKey(q)) || cut.has(`${q.owner}:${shotId(q)}`);

    for (const q of a.projectiles) {
      const def = defOf(q.owner, q.spell);
      if (!def || def.splashRadius <= 0 || q.age + gap > def.lifetimeTicks || flying(q)) continue;
      if (!b.players.some((p) => p.id === q.owner)) continue; // left, and took it along
      const shown = this.blasts.get(projectileKey(q));
      // With snapshots lost it may have ended anywhere on the way: take what we showed if that was on its path.
      const t = shown ? nearestOnPath(q, gap, shown) : (gap - 1) / 2;
      show(q, q.x + q.vx * t, q.y + q.vy * t);
    }

    // Projectiles of drawn spells that hit someone the moment they appeared.
    for (const k of [...b.strokes, ...a.strokes]) {
      const def = defOf(k.owner, k.spell);
      if (!def || k.castTick < 0) continue;
      strokeDrops(k.points, def.drawCount).forEach(([x, y], i) => {
        const q = { owner: k.owner, spawnTick: k.castTick + dropDelay(def, i), slot: k.slot, shot: i, spell: k.spell, charged: 0 };
        if (q.spawnTick > a.tick && q.spawnTick <= b.tick && !flying(q)) show(q, x, y);
      });
    }

    // Cast point-blank and gone before the next snapshot, so in none at all.
    for (const p of b.players) {
      const old = a.players.find((x) => x.id === p.id);
      if (!old || p.id === this.playerId) continue;
      SPELL_SLOTS.forEach((s, slot) => {
        const spell = p[s.spell], def = defOf(p.id, spell);
        if (!def || def.kind !== SpellKind.Projectile || def.splashRadius <= 0 || def.castTicks > 0 || p[s.cooldown] <= old[s.cooldown]) return;
        const spawnTick = b.tick - (def.cooldownTicks - p[s.cooldown]);
        if (spawnTick <= a.tick) return;
        const { width, height } = this.config.player, reach = def.speed / ONE;
        const charged = isCharged(old, def) && !isCharged(p, def) ? 1 : 0;
        for (let shot = 0; shot < def.count; shot++) {
          const q = { owner: p.id, spawnTick, slot, shot, spell, charged }, angle = shotAngle(p.castAim, def, shot);
          if (!flying(q)) show(q, p.x + width / 2 + cosA(angle) * reach, p.y + height / 3 + sinA(angle) * reach);
        }
      });
    }
  }

  private lastInputBefore(tick: number): InputFrame {
    for (let t = tick - 1; t > tick - HISTORY; t--) {
      const f = this.inputs.get(t);
      if (f) return f;
    }
    return NEUTRAL_INPUT;
  }

  private localPx(): { x: number; y: number } | null {
    const p = this.sim?.getPlayer(this.playerId);
    return p ? { x: p.x / SUBPX, y: p.y / SUBPX } : null;
  }

  /** Snapshots bracketing `t`, and how far between them t is. Holds the newest if t is past it. */
  private snapshotPair(t: number): [SimState | undefined, SimState | undefined, number] {
    const s = this.snaps;
    if (s.length === 0) return [undefined, undefined, 0];
    if (t <= s[0]!.tick) return [s[0], s[0], 1];
    for (let i = s.length - 1; i > 0; i--) {
      const a = s[i - 1]!, b = s[i]!;
      if (a.tick <= t) {
        if (t >= b.tick) return [b, b, 1];
        return [a, b, (t - a.tick) / (b.tick - a.tick)];
      }
    }
    return [s.at(-1), s.at(-1), 1];
  }

  /**
   * Remote players are drawn in the past but platforms at the present, so a
   * remote player riding a moving platform would float off it. Shift riders
   * by how far their platform moved between the two times.
   */
  private alignRidersToPlatforms(players: Map<number, PlayerPose>, platformTick: number, remoteTick: number): void {
    const map = this.map;
    for (const [id, pose] of players) {
      if (id === this.playerId) continue;
      const g = pose.state.groundId;
      const path = g >= map.staticCount ? map.solids[g]?.path : null;
      if (!path) continue;
      const now = offsetAt(path, platformTick), then = offsetAt(path, remoteTick);
      players.set(id, { ...pose, x: pose.x + (now.x - then.x) / SUBPX, y: pose.y + (now.y - then.y) / SUBPX });
    }
  }
}

/** How many ticks (0..gap) along its flight a projectile comes closest to a point. */
function nearestOnPath(q: { x: number; y: number; vx: number; vy: number }, gap: number, to: { x: number; y: number }): number {
  const vv = q.vx * q.vx + q.vy * q.vy;
  return vv === 0 ? 0 : Math.max(0, Math.min(gap, ((to.x - q.x) * q.vx + (to.y - q.y) * q.vy) / vv));
}

const tmpA = { x: 0, y: 0 };
const tmpB = { x: 0, y: 0 };

function offsetAt(path: NonNullable<CompiledMap['solids'][number]['path']>, t: number): { x: number; y: number } {
  const i = Math.floor(t), f = t - i;
  pathOffset(path, i, tmpA);
  pathOffset(path, i + 1, tmpB);
  return { x: tmpA.x + (tmpB.x - tmpA.x) * f, y: tmpA.y + (tmpB.y - tmpA.y) * f };
}

/** A shrine opened or claimed between two authoritative states, as events stamped with the newer tick. */
export function shrineEvents({ shrine: a }: Readonly<SimState>, { tick, shrine: b }: Readonly<SimState>): SimEvent[] {
  if (!a || !b) return [];
  const about = { tick, player: -1, x: 0, y: 0 } as const, out: SimEvent[] = [];
  if (b.claims > a.claims) out.push({ ...about, type: 'shrineClaim', other: b.lastSide, value: a.area });
  if (b.opensIn === 0 && (a.opensIn > 0 || b.claims > a.claims)) out.push({ ...about, type: 'shrineOpen', other: -1, value: b.area });
  return out;
}

/** Damage, blocked hits, deaths and respawns between two authoritative states, as events stamped with the newer tick. */
function lifeEvents(a: SimState, b: SimState, cfg: PlayerConfig): SimEvent[] {
  const out: SimEvent[] = [];
  for (const p of b.players) {
    const q = a.players.find((x) => x.id === p.id);
    if (!q) continue;
    const cx = p.x + (cfg.width >> 1), cy = p.y + (cfg.height >> 1);
    if (p.deaths > q.deaths) {
      if (q.hp > 0) out.push({ tick: b.tick, type: 'hit', player: p.id, other: p.lastHitBy, value: q.hp, x: cx, y: cy });
      out.push({ tick: b.tick, type: 'death', player: p.id, other: p.lastHitBy, value: 0, x: cx, y: cy });
    } else if (p.hp < q.hp) {
      out.push({ tick: b.tick, type: 'hit', player: p.id, other: p.lastHitBy, value: q.hp - p.hp, x: cx, y: cy });
    }
    if (p.blockedTick > q.blockedTick) out.push({ tick: b.tick, type: 'blocked', player: p.id, other: p.blockedBy, value: 0, x: cx, y: cy });
    if (q.respawnTicks > 0 && p.respawnTicks === 0) {
      out.push({ tick: b.tick, type: 'respawn', player: p.id, other: -1, value: 0, x: cx, y: cy });
    }
  }
  return out;
}
