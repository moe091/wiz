import {
  MAX_VIEW_DELAY, NEUTRAL_INPUT, PLAYER_FIELDS, SUBPX, Simulation, TICK_RATE, compileMap, copyState, hashConfig, pathOffset, readConfig,
  readState, type CompiledMap, type InputFrame, type MapDef, type PlayerConfig, type PlayerState, type SimConfig,
  type SimEvent, type SimState,
} from '@wiz/sim';
import {
  MAX_INPUT_BATCH, PROTOCOL_VERSION, ProtocolError, decodeServer, encodeClient,
  type Connection, type ServerMessage,
} from '@wiz/protocol';
import { EventQueue } from './EventQueue.js';
import {
  interpolatePlayers, interpolateProjectiles, platformOffsets, type PlayerPose, type ProjectilePose, type RenderView,
} from './RenderView.js';
import type { Session } from './Session.js';

export interface OnlineSessionOptions {
  readonly connection: Connection;
  readonly resolveMap: (id: string) => MapDef;
  readonly name?: string;
  /** How far behind the newest snapshot remote players are drawn, in ticks. */
  readonly interpDelayTicks?: number;
  /** How early (ticks) we want our inputs to reach the server. More = safer against jitter, more latency. */
  readonly targetSlackTicks?: number;
  /** Past inputs repeated in every packet, to survive packet loss. */
  readonly inputRedundancy?: number;
}

export type OnlinePhase = 'connecting' | 'playing' | 'closed';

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
  bytesIn: number;
  bytesOut: number;
  /** Ticks remote players are drawn behind the newest snapshot right now. */
  remoteDelay: number;
}

const HISTORY = 256;
const MAX_SNAPSHOTS = 64;
/** Fields compared to detect a local misprediction. */
const CHECK_FIELDS = ['x', 'y', 'vx', 'vy', 'mana', 'dashTicks', 'grounded'] as const;

/**
 * Online play over any Connection.
 *
 * - Our player is predicted: inputs apply to a local Simulation immediately
 *   and are sent (redundantly) to the server.
 * - Each snapshot is authoritative: restore it, then re-run our inputs from
 *   its tick up to the present. Visual corrections are smoothed out.
 * - The clock runs slightly fast or slow so our inputs reach the server
 *   targetSlackTicks ahead of when it needs them.
 * - Remote players are drawn from the snapshot buffer, interpDelayTicks
 *   behind the newest snapshot, interpolated. Players pass through each
 *   other, so remote players never affect our prediction.
 */
export class OnlineSession implements Session {
  phase: OnlinePhase = 'connecting';
  closeReason = '';
  /** Map the server is running, known after the welcome. */
  mapId = '';
  clockScale = 1;
  readonly stats: NetStats = {
    rttMs: 0, slack: 0, slackJitter: 0, targetSlack: 0, lead: 0, clockScale: 1, snapshots: 0, mispredictions: 0, lastCorrectionPx: 0,
    resyncs: 0, bytesIn: 0, bytesOut: 0, remoteDelay: 0,
  };

  private readonly conn: Connection;
  private readonly opts: Required<Omit<OnlineSessionOptions, 'connection' | 'resolveMap' | 'name'>>;
  private readonly inbox: Uint8Array[] = [];
  private playerId = -1;
  private config: SimConfig | null = null;
  private compiled: CompiledMap | null = null;
  private sim: Simulation | null = null;
  private readonly prev: SimState = { tick: 0, rng: 0, players: [], projectiles: [] };
  private readonly events = new EventQueue();

  /** Our inputs by tick (what we predicted with and what we resend). */
  private readonly inputs = new Map<number, InputFrame>();
  /** Our predicted player state at each tick, to compare with snapshots. */
  private readonly predicted = new Map<number, PlayerState>();
  private lastAuthTick = -1;
  private readonly snaps: SimState[] = [];
  /** Render clock for remote players, in (fractional) ticks. */
  private remoteClock = 0;
  /** Visual offset (px) being smoothed out after a correction. */
  private readonly correction = { x: 0, y: 0 };
  /**
   * Remote casts reach us late, so their projectiles first appear already
   * some way out. Each starts drawn at the caster and blends into its true
   * path: the offset (px) still being blended out, by projectile key.
   */
  private readonly castBlend = new Map<string, { x: number; y: number }>();

  private helloAt = 0;
  private lastNow = -1;
  private lastPingAt = -Infinity;
  private pingId = 0;
  private slackSamples = 0;

  constructor(private readonly options: OnlineSessionOptions) {
    this.conn = options.connection;
    this.opts = { interpDelayTicks: 3, targetSlackTicks: 2, inputRedundancy: 8, ...stripUndefined(options) };
    if (this.opts.inputRedundancy < 1 || this.opts.inputRedundancy > MAX_INPUT_BATCH) {
      throw new RangeError(`inputRedundancy must be 1..${MAX_INPUT_BATCH}`);
    }
    this.conn.onMessage = (d) => this.inbox.push(d);
    this.conn.onClose = (reason) => this.close(reason);
    this.send(encodeClient({ type: 'hello', protocol: PROTOCOL_VERSION, name: options.name ?? 'player' }), 'reliable');
  }

  get ready(): boolean {
    return this.phase === 'playing';
  }

  get map(): CompiledMap {
    if (!this.compiled) throw new Error('not connected yet');
    return this.compiled;
  }

  get playerConfig(): PlayerConfig {
    if (!this.config) throw new Error('not connected yet');
    return this.config.player;
  }

  get localPlayerIds(): readonly number[] {
    return this.playerId >= 0 ? [this.playerId] : [];
  }

  pump(now: number): void {
    if (this.lastNow < 0) {
      this.lastNow = now;
      this.helloAt ||= now;
    }
    const dt = Math.max(0, now - this.lastNow);
    this.lastNow = now;

    for (const data of this.inbox.splice(0)) {
      this.stats.bytesIn += data.length;
      let m: ServerMessage;
      try {
        m = decodeServer(data);
      } catch (e) {
        if (e instanceof ProtocolError) continue;
        throw e;
      }
      this.handle(m, now);
      if (this.phase === 'closed') return;
    }
    if (this.phase !== 'playing') return;

    this.remoteClock += (dt * TICK_RATE) / 1000;
    const decay = Math.pow(0.8, dt / (1000 / 60));
    this.correction.x *= decay;
    this.correction.y *= decay;
    for (const b of this.castBlend.values()) {
      b.x *= decay;
      b.y *= decay;
    }

    if (now - this.lastPingAt > 1000) {
      this.lastPingAt = now;
      this.send(encodeClient({ type: 'ping', id: this.pingId++, time: now }), 'unreliable');
    }
  }

  tick(frames: readonly InputFrame[]): void {
    const sim = this.sim;
    if (this.phase !== 'playing' || !sim) return;
    const t = sim.tick;
    const src = frames[0] ?? NEUTRAL_INPUT;
    // How far in the past we see remote players right now: the server rewinds part of this for our hits.
    const viewDelay = Math.max(0, Math.min(MAX_VIEW_DELAY, Math.round(t - this.remoteClock)));
    const f: InputFrame = { buttons: src.buttons, aim: src.aim, viewDelay };
    this.inputs.set(t, f);
    this.stepPredicted(f);

    const n = Math.min(this.opts.inputRedundancy, t - this.lastAuthTick + 1, t + 1);
    const batch: InputFrame[] = [];
    for (let i = t - n + 1; i <= t; i++) batch.push(this.inputs.get(i) ?? NEUTRAL_INPUT);
    this.send(encodeClient({ type: 'input', firstTick: t - n + 1, frames: batch }), 'unreliable');

    this.inputs.delete(t - HISTORY);
    this.predicted.delete(t - HISTORY);
    this.stats.lead = sim.tick - this.lastAuthTick;
  }

  view(alpha: number): RenderView {
    const sim = this.sim!;
    const cfg = this.playerConfig;
    const map = this.map;
    const isLocal = (id: number): boolean => id === this.playerId;
    const players = new Map<number, PlayerPose>();

    interpolatePlayers(this.prev, sim.state, alpha, cfg, players, isLocal);
    const me = players.get(this.playerId);
    if (me) players.set(this.playerId, { x: me.x + this.correction.x, y: me.y + this.correction.y, state: me.state });

    // Remote players, from the snapshot buffer at remoteClock.
    const [a, b, frac] = this.snapshotPair(this.remoteClock);
    if (a && b) {
      interpolatePlayers(a, b, frac, cfg, players, (id) => !isLocal(id));
      this.alignRidersToPlatforms(players, sim.tick - 1 + alpha, a.tick + (b.tick - a.tick) * frac);
      this.stats.remoteDelay = this.lastAuthTick - (a.tick + (b.tick - a.tick) * frac);
    }

    // Projectiles are deterministic once launched, so all of them are drawn at the present, from prediction.
    const spells = this.config!.spells;
    const projectiles: ProjectilePose[] = interpolateProjectiles(this.prev, sim.state, alpha, spells).map((q) => {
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
      map, playerConfig: cfg, spells, localPlayerIds: this.localPlayerIds, tick: sim.tick, players,
      solidOffsets: platformOffsets(map, sim.tick, alpha), projectiles,
    };
  }

  drainEvents(): SimEvent[] {
    return this.events.drain();
  }

  dispose(): void {
    this.conn.close('client left');
    this.close('client left');
  }

  private handle(m: ServerMessage, now: number): void {
    switch (m.type) {
      case 'welcome': {
        if (m.protocol !== PROTOCOL_VERSION) return this.fail(`server protocol ${m.protocol}`);
        let cfg: SimConfig;
        try {
          cfg = readConfig(m.config);
        } catch (e) {
          return this.fail(`bad config: ${String(e)}`);
        }
        if (hashConfig(cfg) !== m.configHash) return this.fail('config hash mismatch');
        let def: MapDef;
        try {
          def = this.options.resolveMap(m.mapId);
        } catch {
          return this.fail(`unknown map ${m.mapId}`);
        }
        this.config = cfg;
        this.compiled = compileMap(def);
        this.playerId = m.playerId;
        this.mapId = m.mapId;
        this.stats.rttMs = now - this.helloAt;
        break;
      }
      case 'snapshot':
        this.onSnapshot(m);
        break;
      case 'pong': {
        const rtt = now - m.time;
        if (rtt >= 0) this.stats.rttMs = this.stats.rttMs ? this.stats.rttMs * 0.8 + rtt * 0.2 : rtt;
        break;
      }
      case 'reject':
        this.fail(m.reason);
        break;
    }
  }

  private onSnapshot(m: Extract<ServerMessage, { type: 'snapshot' }>): void {
    if (!this.config || !this.compiled) return; // snapshot before welcome: ignore
    if (m.tick <= this.lastAuthTick) return; // stale or duplicate
    let state: SimState;
    try {
      state = readState(m.state);
    } catch {
      return;
    }
    this.stats.snapshots++;
    const before = this.snaps.at(-1);
    if (before) this.events.push(lifeEvents(before, state, this.config.player));
    this.snaps.push(state);
    if (this.snaps.length > MAX_SNAPSHOTS) this.snaps.shift();

    if (this.slackSamples++ === 0) {
      this.stats.slack = m.inputSlack;
    } else {
      this.stats.slackJitter = this.stats.slackJitter * 0.95 + Math.abs(m.inputSlack - this.stats.slack) * 0.05;
      this.stats.slack = this.stats.slack * 0.9 + m.inputSlack * 0.1;
    }
    // Jittery links need more margin, or inputs arrive late and the server has to guess.
    this.stats.targetSlack = Math.max(this.opts.targetSlackTicks, Math.ceil(1 + this.stats.slackJitter * 3));

    if (!this.sim) {
      this.sim = new Simulation(this.compiled, { config: this.config });
      this.lastAuthTick = m.tick;
      this.resync(m.state);
      this.remoteClock = m.tick - this.opts.interpDelayTicks;
      this.phase = 'playing';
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
    }

    // Keep remote players interpDelayTicks behind the newest snapshot.
    const target = m.tick - this.opts.interpDelayTicks;
    const err = target - this.remoteClock;
    this.remoteClock = Math.abs(err) > 10 ? target : this.remoteClock + err * 0.1;

    // Nudge our clock so inputs arrive targetSlackTicks early.
    const slackErr = this.stats.targetSlack - this.stats.slack;
    this.clockScale = 1 + Math.max(-0.1, Math.min(0.1, slackErr * 0.02));
    this.stats.clockScale = this.clockScale;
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
    const oneWayTicks = Math.ceil((this.stats.rttMs / 2) * (TICK_RATE / 1000));
    const lead = oneWayTicks + Math.max(this.opts.targetSlackTicks, this.stats.targetSlack) + 1;
    for (let i = 0; i < lead; i++) this.stepPredicted(this.inputs.get(sim.tick) ?? NEUTRAL_INPUT);
  }

  private stepPredicted(f: InputFrame): void {
    const sim = this.sim!;
    if (this.playerId >= 0 && sim.getPlayer(this.playerId)) sim.setInput(this.playerId, f);
    copyState(sim.state, this.prev);
    const events = sim.step();
    // Trust prediction only where it is exact: our own movement and casts, and explosions on terrain
    // (projectiles are deterministic once launched). Damage, deaths and respawns come from snapshots.
    this.events.push(events.filter((e) =>
      e.type === 'explode' || (e.player === this.playerId && e.type !== 'hit' && e.type !== 'death' && e.type !== 'respawn')));
    this.events.prune(sim.tick);
    const me = sim.getPlayer(this.playerId);
    if (me) {
      const copy = {} as PlayerState;
      for (const k of PLAYER_FIELDS) copy[k] = me[k];
      this.predicted.set(sim.tick, copy);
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
      players.set(id, { x: pose.x + (now.x - then.x) / SUBPX, y: pose.y + (now.y - then.y) / SUBPX, state: pose.state });
    }
  }

  private send(data: Uint8Array, channel: 'reliable' | 'unreliable'): void {
    if (!this.conn.open) return;
    this.stats.bytesOut += data.length;
    this.conn.send(data, channel);
  }

  private fail(reason: string): void {
    this.conn.close(reason);
    this.close(reason);
  }

  private close(reason: string): void {
    if (this.phase === 'closed') return;
    this.phase = 'closed';
    this.closeReason = reason;
  }
}

const tmpA = { x: 0, y: 0 };
const tmpB = { x: 0, y: 0 };

function offsetAt(path: NonNullable<CompiledMap['solids'][number]['path']>, t: number): { x: number; y: number } {
  const i = Math.floor(t), f = t - i;
  pathOffset(path, i, tmpA);
  pathOffset(path, i + 1, tmpB);
  return { x: tmpA.x + (tmpB.x - tmpA.x) * f, y: tmpA.y + (tmpB.y - tmpA.y) * f };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Damage, deaths and respawns between two authoritative states, as events stamped with the newer tick. */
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
    if (q.respawnTicks > 0 && p.respawnTicks === 0) {
      out.push({ tick: b.tick, type: 'respawn', player: p.id, other: -1, value: 0, x: cx, y: cy });
    }
  }
  return out;
}
