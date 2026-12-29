import type { PlayerConfig } from './config.js';
import { idiv, seconds } from './fixed.js';
import { AIM_STEPS } from './input.js';
import { DEFAULT_LOADOUT, SPELL_SLOTS, SpellId, type SpellDef } from './spells.js';
import { StatusId, type StatusGrant } from './statuses.js';
import { MAX_BUILD, hpPerSecond, type Build, type StatChange, type UpgradeEffects } from './upgrades.js';

/*
 * Every upgrade there is, and the rules for having them together. What an
 * upgrade does to a player is its effects (upgrades.ts): only those go into
 * SimConfig and matter while playing. The rest is for picking them between
 * rounds, on the server and on the upgrade screen.
 */

/** In order: a higher number is rarer. */
export const Rarity = { Common: 0, Rare: 1, Epic: 2, Legendary: 3 } as const;
export type Rarity = (typeof Rarity)[keyof typeof Rarity];

/** Where items are worn. */
export type EquipmentSlot = 'shoes' | 'armor' | 'staff' | 'cloak' | 'amulet';

export interface UpgradeDef {
  readonly kind: 'talent' | 'item' | 'spell' | 'spellUpgrade';
  readonly rarity: Rarity;
  /**
   * Of upgrades in the same group a player has one at a time, and a new one
   * replaces the old: the equipment slot of an item, or a name shared by the
   * ranks of a talent. Null: takes nobody's place, and can be had many times over.
   */
  readonly group: string | null;
  /** What a spell upgrade is for: only those who have this spell can take it. */
  readonly spell: SpellId | null;
  /** Spells without which it does nothing, besides that one: only those who have them can take it. */
  readonly needs: readonly SpellId[];
  readonly effects: UpgradeEffects;
}

const degrees = (n: number): number => idiv(n * AIM_STEPS, 360);
const change = (stat: keyof PlayerConfig, by: { pct?: number; add?: number }): StatChange => ({ stat, pct: by.pct ?? 0, add: by.add ?? 0 });
const NOTHING: UpgradeEffects = { stats: [], spells: [], whenHurt: [], gives: [] };
const stats = (...changes: StatChange[]): UpgradeEffects => ({ ...NOTHING, stats: changes });
const whenHurt = (...grants: StatusGrant[]): UpgradeEffects => ({ ...NOTHING, whenHurt: grants });
const stacking = (...changes: StatChange[]): UpgradeDef => ({ kind: 'talent', rarity: Rarity.Common, group: null, spell: null, needs: [], effects: stats(...changes) });
/** One that can be had only once, or in one of its ranks. */
const talent = (group: string, rarity: Rarity, effects: UpgradeEffects): UpgradeDef => ({ kind: 'talent', rarity, group, spell: null, needs: [], effects });
const item = (slot: EquipmentSlot, rarity: Rarity, effects: UpgradeEffects): UpgradeDef => ({ kind: 'item', rarity, group: slot, spell: null, needs: [], effects });
/** Changes to one spell. To be had once. */
const spellUpgrade = (name: string, spell: SpellId, rarity: Rarity, ...changes: (readonly [keyof SpellDef, { pct?: number; add?: number }])[]): UpgradeDef => ({
  kind: 'spellUpgrade', rarity, group: name, spell, needs: [],
  effects: { ...NOTHING, spells: changes.map(([stat, by]) => ({ spell, stat, pct: by.pct ?? 0, add: by.add ?? 0 })) },
});
const needing = (def: UpgradeDef, ...needs: SpellId[]): UpgradeDef => ({ ...def, needs });
/** A spell to have, in the next free slot. */
const newSpell = (name: string, rarity: Rarity, spell: SpellId): UpgradeDef => ({ kind: 'spell', rarity, group: name, spell: null, needs: [], effects: { ...NOTHING, gives: [spell] } });
const revenge = (rarity: Rarity, power: number, lasts: number): UpgradeDef =>
  talent('revenge', rarity, whenHurt({ status: StatusId.Vengeful, ticks: seconds(lasts), power }));

/**
 * An upgrade's id is its index in UPGRADES and in SimConfig.upgrades: it goes
 * over the wire, so append only. The plain ones that stack (up to Quickstep)
 * fill up the choices until there are enough others (docs/UPGRADES.md).
 */
export const UpgradeId = {
  Swiftness: 0, Clarity: 1, Vitality: 2, Warding: 3, Renewal: 4, Leeching: 5, Quickstep: 6,
  CommonBoots: 7, RareBoots: 8, EpicBoots: 9,
  CommonAmulet: 10, RareAmulet: 11, EpicAmulet: 12, WizardsAmulet: 13,
  VampiricCloak: 14,
  DeepFreeze: 15, Revenge1: 16, Revenge2: 17, Revenge3: 18, EscapistBoots: 19,
  Hail: 20, Shatter: 21, SplitFire: 22, Slam: 23, Icicles: 24,
} as const;
export type UpgradeId = (typeof UpgradeId)[keyof typeof UpgradeId];

const BY_ID: Readonly<Record<UpgradeId, UpgradeDef>> = {
  [UpgradeId.Swiftness]: stacking(change('maxRunSpeed', { pct: 5 })),
  [UpgradeId.Clarity]: stacking(change('manaRegenPerTick', { pct: 5 })),
  [UpgradeId.Vitality]: stacking(change('maxHp', { add: 10 })),
  [UpgradeId.Warding]: stacking(change('damageTakenPermille', { pct: -5 })),
  [UpgradeId.Renewal]: stacking(change('hpRegenPerTick', { add: hpPerSecond(1) })),
  [UpgradeId.Leeching]: stacking(change('lifestealPct', { add: 5 })),
  [UpgradeId.Quickstep]: stacking(change('dashCooldownTicks', { pct: -10 })),
  [UpgradeId.CommonBoots]: item('shoes', Rarity.Common, stats(change('maxRunSpeed', { pct: 6 }))),
  [UpgradeId.RareBoots]: item('shoes', Rarity.Rare, stats(change('maxRunSpeed', { pct: 12 }))),
  [UpgradeId.EpicBoots]: item('shoes', Rarity.Epic, stats(change('maxRunSpeed', { pct: 20 }))),
  [UpgradeId.CommonAmulet]: item('amulet', Rarity.Common, stats(change('maxMana', { pct: 10 }))),
  [UpgradeId.RareAmulet]: item('amulet', Rarity.Rare, stats(change('maxMana', { pct: 20 }))),
  [UpgradeId.EpicAmulet]: item('amulet', Rarity.Epic, stats(change('maxMana', { pct: 30 }))),
  [UpgradeId.WizardsAmulet]: item('amulet', Rarity.Epic, stats(change('maxMana', { pct: 15 }), change('manaRegenPerTick', { pct: 15 }))),
  [UpgradeId.VampiricCloak]: item('cloak', Rarity.Rare, stats(change('lifestealPct', { add: 10 }))),
  [UpgradeId.DeepFreeze]: needing(talent('deepFreeze', Rarity.Epic, stats(change('freezeBonusPct', { add: 20 }), change('freezeBonusTicks', { add: seconds(0.5) }))), SpellId.Icicles),
  [UpgradeId.Revenge1]: revenge(Rarity.Common, 20, 3),
  [UpgradeId.Revenge2]: revenge(Rarity.Rare, 25, 3.5),
  [UpgradeId.Revenge3]: revenge(Rarity.Epic, 30, 4),
  [UpgradeId.EscapistBoots]: item('shoes', Rarity.Epic, whenHurt({ status: StatusId.Fleeing, ticks: seconds(2.5), power: 35 })),
  [UpgradeId.Hail]: spellUpgrade('hail', SpellId.Icicles, Rarity.Rare, ['drawSpreadTicks', { pct: -100 }]),
  [UpgradeId.Shatter]: needing(spellUpgrade('shatter', SpellId.Fireball, Rarity.Epic, ['shatterPct', { add: 40 }]), SpellId.Icicles),
  // Three balls push a third as hard each, so that a fireball jump is as strong as with one.
  [UpgradeId.SplitFire]: spellUpgrade('splitFire', SpellId.Fireball, Rarity.Legendary,
    ['count', { add: 2 }], ['fanAngle', { add: degrees(8) }], ['size', { pct: -50 }], ['terrainSize', { pct: -50 }],
    ['directDamage', { pct: -40 }], ['splashDamage', { pct: -40 }], ['directKnockback', { pct: -67 }], ['splashKnockback', { pct: -67 }]),
  [UpgradeId.Slam]: newSpell('slam', Rarity.Rare, SpellId.Slam),
  [UpgradeId.Icicles]: newSpell('icicles', Rarity.Rare, SpellId.Icicles),
};
export const UPGRADES: readonly UpgradeDef[] = Object.values(BY_ID); // integer keys come out in ascending order

/** Whether two upgrades can't be had together. */
export function sameGroup(a: UpgradeDef, b: UpgradeDef): boolean {
  return a.group !== null && a.group === b.group;
}

/** What someone with this build would lose by taking an upgrade, or null. */
export function replacedBy(build: Build, id: number, catalogue = UPGRADES): number | null {
  const def = catalogue[id];
  return def ? build.find((had) => sameGroup(catalogue[had]!, def)) ?? null : null;
}

/** The spells someone with this build has: those everybody starts with, and those they picked. */
export const spellsOf = (build: Build, catalogue = UPGRADES): readonly number[] => [...DEFAULT_LOADOUT, ...build.flatMap((id) => catalogue[id]?.effects.gives ?? [])];

/** Whether an upgrade is any use to someone with this build: never what they have, something less rare in its place, a change to a spell they don't have, or a spell they have no slot for. */
export function canTake(build: Build, id: number, catalogue = UPGRADES): boolean {
  const def = catalogue[id];
  if (!def) return false;
  const spells = spellsOf(build, catalogue);
  if (def.spell !== null && !spells.includes(def.spell)) return false;
  if (!def.needs.every((id) => spells.includes(id))) return false;
  if (def.effects.gives.length > 0 && spells.length + def.effects.gives.length > SPELL_SLOTS.length) return false;
  const old = replacedBy(build, id, catalogue);
  return old === null ? build.length < MAX_BUILD : old !== id && catalogue[old]!.rarity <= def.rarity;
}

/** The build with an upgrade added, in place of what it replaces. */
export function addToBuild(build: Build, id: number, catalogue = UPGRADES): Build {
  const old = replacedBy(build, id, catalogue);
  return [...build.filter((had) => had !== old), id];
}
