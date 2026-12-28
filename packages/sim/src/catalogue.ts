import type { PlayerConfig } from './config.js';
import { seconds } from './fixed.js';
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
  readonly kind: 'talent' | 'item';
  readonly rarity: Rarity;
  /**
   * Of upgrades in the same group a player has one at a time, and a new one
   * replaces the old: the equipment slot of an item, or a name shared by the
   * ranks of a talent. Null: takes nobody's place, and can be had many times over.
   */
  readonly group: string | null;
  readonly effects: UpgradeEffects;
}

const change = (stat: keyof PlayerConfig, by: { pct?: number; add?: number }): StatChange => ({ stat, pct: by.pct ?? 0, add: by.add ?? 0 });
const stats = (...changes: StatChange[]): UpgradeEffects => ({ stats: changes, whenHurt: [] });
const whenHurt = (...grants: StatusGrant[]): UpgradeEffects => ({ stats: [], whenHurt: grants });
const stacking = (...changes: StatChange[]): UpgradeDef => ({ kind: 'talent', rarity: Rarity.Common, group: null, effects: stats(...changes) });
/** One that can be had only once, or in one of its ranks. */
const talent = (group: string, rarity: Rarity, effects: UpgradeEffects): UpgradeDef => ({ kind: 'talent', rarity, group, effects });
const item = (slot: EquipmentSlot, rarity: Rarity, effects: UpgradeEffects): UpgradeDef => ({ kind: 'item', rarity, group: slot, effects });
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
  [UpgradeId.DeepFreeze]: talent('deepFreeze', Rarity.Epic, stats(change('freezeBonusPct', { add: 20 }), change('freezeBonusTicks', { add: seconds(0.5) }))),
  [UpgradeId.Revenge1]: revenge(Rarity.Common, 20, 3),
  [UpgradeId.Revenge2]: revenge(Rarity.Rare, 25, 3.5),
  [UpgradeId.Revenge3]: revenge(Rarity.Epic, 30, 4),
  [UpgradeId.EscapistBoots]: item('shoes', Rarity.Epic, whenHurt({ status: StatusId.Fleeing, ticks: seconds(2.5), power: 35 })),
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

/** Whether an upgrade is any use to someone with this build: never what they have, or something less rare in its place. */
export function canTake(build: Build, id: number, catalogue = UPGRADES): boolean {
  const def = catalogue[id];
  if (!def) return false;
  const old = replacedBy(build, id, catalogue);
  return old === null ? build.length < MAX_BUILD : old !== id && catalogue[old]!.rarity <= def.rarity;
}

/** The build with an upgrade added, in place of what it replaces. */
export function addToBuild(build: Build, id: number, catalogue = UPGRADES): Build {
  const old = replacedBy(build, id, catalogue);
  return [...build.filter((had) => had !== old), id];
}
