import { SPELL_SLOTS, SUBPX, asReleased, isAlly, isCharged, seconds, type PlayerConfig, type PlayerState, type ShrineState, type SpellDef } from '@wiz/sim';
import type { Heading, Navigator } from '../navigation.js';

/** A spell it could cast now: equipped, not on cooldown and affordable. */
export interface ReadySpell {
  /** SpellId. */
  readonly id: number;
  readonly button: number;
  /** As this bot would cast it now, upgrades included, and charged if it is. */
  readonly def: SpellDef;
}

/** Somebody else, by their centre. */
export interface Seen {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
}

/** What a bot knows, in px and px/tick. Nothing here is about one particular spell. */
export interface BotSense {
  readonly self: {
    /** Where its spells come from. */
    readonly x: number;
    readonly y: number;
    /** 0..1 */
    readonly mana: number;
    readonly canDash: boolean;
    readonly spells: readonly ReadySpell[];
    /** What it stands on, if anything. Drop through a ledge with Down and Jump. */
    readonly ground?: 'solid' | 'ledge' | null;
    /** There is a drop to its left or right. */
    readonly drop?: { readonly left: boolean; readonly right: boolean };
  };
  /** The nearest opponent that can be hurt, or null. */
  readonly target: Seen | null;
  /** Something solid is between it and the target. */
  readonly hidden?: boolean;
  /** Following the route matters more than the target, which it still shoots at. */
  readonly must?: boolean;
  /** The way to the target. Without one it goes straight for it. */
  readonly route?: Heading | null;
}

/** Leaves for a shrine this long before it opens. */
const SHRINE_AHEAD = seconds(12);

/** Player `id`'s view of the others; null while it is dead or gone. With a navigator it also knows the way to them, and to a shrine. */
export function senseFor(
  players: Iterable<Readonly<PlayerState>>, id: number, cfg: PlayerConfig,
  spellOf: (p: Readonly<PlayerState>, spell: number) => SpellDef | undefined, nav?: Navigator, shrine: Readonly<ShrineState> | null = null,
): BotSense | null {
  const all = [...players], me = all.find((p) => p.id === id);
  if (!me || me.respawnTicks > 0) return null;
  const x = (me.x + cfg.width / 2) / SUBPX, y = (me.y + cfg.height / 3) / SUBPX;
  const seen = (p: Readonly<PlayerState>): Seen =>
    ({ x: (p.x + cfg.width / 2) / SUBPX, y: (p.y + cfg.height / 2) / SUBPX, vx: p.vx / SUBPX, vy: p.vy / SUBPX });
  const spells = SPELL_SLOTS.flatMap((s): ReadySpell[] => {
    const def = spellOf(me, me[s.spell]);
    return def && me[s.cooldown] === 0 && me.mana >= def.manaCost ? [{ id: me[s.spell], button: s.button, def: asReleased(def, { charged: isCharged(me, def) ? 1 : 0 })! }] : [];
  });
  const ground = me.grounded ? (nav?.map.solids[me.groundId]?.oneWay ? 'ledge' : 'solid') : null;
  const my = (me.y + cfg.height / 2) / SUBPX;
  const drop = nav && ground ? { left: nav.grid.dropAhead(x, my, -1), right: nav.grid.dropAhead(x, my, 1) } : { left: false, right: false };
  const self = { x, y, mana: me.mana / cfg.maxMana, canDash: me.dashCooldown === 0, spells, ground, drop } as const;
  const others = all.filter((p) => p.id !== id && !isAlly(me.side, p) && p.respawnTicks === 0 && p.spawnProtect === 0);
  const area = shrine && shrine.opensIn < SHRINE_AHEAD ? nav?.map.shrines[shrine.area] : undefined;
  const plan = nav?.plan(me, others, cfg, area);
  if (plan) return { self, target: plan.target && seen(plan.target), hidden: !plan.visible, route: plan.heading, must: plan.must };
  let target: Seen | null = null, nearest = Infinity;
  for (const p of others) {
    const t = seen(p), d = Math.hypot(t.x - x, t.y - y);
    if (d < nearest) [nearest, target] = [d, t];
  }
  return { self, target };
}
