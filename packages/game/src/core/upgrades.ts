import { Rarity, SpellId, UPGRADES, UpgradeId, type Build, type EquipmentSlot } from '@wiz/sim';

/** What players read about an upgrade. What it does, its kind and its rarity are in the sim's UPGRADES. */
export interface UpgradeLook {
  readonly name: string;
  readonly text: string;
}

const LOOKS: Readonly<Record<UpgradeId, UpgradeLook>> = {
  [UpgradeId.Swiftness]: { name: 'Swiftness', text: '+5% movement speed' },
  [UpgradeId.Clarity]: { name: 'Clarity', text: '+5% mana regeneration' },
  [UpgradeId.Vitality]: { name: 'Vitality', text: '+10 health' },
  [UpgradeId.Warding]: { name: 'Warding', text: '5% less damage taken' },
  [UpgradeId.Renewal]: { name: 'Renewal', text: '+1 health per second' },
  [UpgradeId.Leeching]: { name: 'Leeching', text: 'Heal for 5% of the damage you deal' },
  [UpgradeId.Quickstep]: { name: 'Quickstep', text: '10% shorter dash cooldown' },
  [UpgradeId.CommonBoots]: { name: 'Common Boots', text: '+6% movement speed' },
  [UpgradeId.RareBoots]: { name: 'Rare Boots', text: '+12% movement speed' },
  [UpgradeId.EpicBoots]: { name: 'Epic Boots', text: '+20% movement speed' },
  [UpgradeId.CommonAmulet]: { name: 'Common Amulet', text: '+10% maximum mana' },
  [UpgradeId.RareAmulet]: { name: 'Rare Amulet', text: '+20% maximum mana' },
  [UpgradeId.EpicAmulet]: { name: 'Epic Amulet', text: '+30% maximum mana' },
  [UpgradeId.WizardsAmulet]: { name: "Wizard's Amulet", text: '+15% maximum mana, +15% mana regeneration' },
  [UpgradeId.VampiricCloak]: { name: 'Vampiric Cloak', text: 'Heal for 10% of the damage you deal' },
  [UpgradeId.DeepFreeze]: { name: 'Deep Freeze', text: 'Your freeze slows by 50% instead of 30% and lasts 0.5 s longer' },
  [UpgradeId.Revenge1]: { name: 'Revenge 1', text: 'After taking damage, heal for 20% of the damage you deal for 3 s' },
  [UpgradeId.Revenge2]: { name: 'Revenge 2', text: 'After taking damage, heal for 25% of the damage you deal for 3.5 s' },
  [UpgradeId.Revenge3]: { name: 'Revenge 3', text: 'After taking damage, heal for 30% of the damage you deal for 4 s' },
  [UpgradeId.EscapistBoots]: { name: 'Escapist Boots', text: '+35% movement speed for 2.5 s after taking damage' },
  [UpgradeId.Hail]: { name: 'Hail', text: 'All icicles fall at once instead of one after the other' },
  [UpgradeId.Shatter]: { name: 'Shatter', text: 'Your fireball deals 40% more damage to frozen players, but ends the freeze' },
  [UpgradeId.SplitFire]: { name: 'Split Fire', text: 'Throw three smaller fireballs, fanned out. Each deals 12 damage instead of 20' },
  [UpgradeId.Slam]: { name: 'Slam', text: 'In the air, shoot straight down, immune until just after landing: 30 damage to whoever is in the way, and a wide shockwave on landing' },
  [UpgradeId.Icicles]: { name: 'Icicles', text: 'Draw a line, and ten icicles fall from along it: 10 damage each, and they slow whoever they hit by 30% for 2.5 s' },
};

/** How a rarity is shown. Its colour is only for upgrade names and frames: players are in the colour of their side. */
export interface RarityLook {
  readonly name: string;
  readonly css: string;
}

const RARITIES: Readonly<Record<Rarity, RarityLook>> = {
  [Rarity.Common]: { name: 'Common', css: '#c3cec7' },
  [Rarity.Rare]: { name: 'Rare', css: '#62b4ff' },
  [Rarity.Epic]: { name: 'Epic', css: '#c58bff' },
  [Rarity.Legendary]: { name: 'Legendary', css: '#ffa63d' },
};

export const rarityLook = (id: number): RarityLook => RARITIES[UPGRADES[id]?.rarity ?? Rarity.Common];

const SLOTS: Readonly<Record<EquipmentSlot, string>> = { shoes: 'Shoes', armor: 'Armor', staff: 'Staff', cloak: 'Cloak', amulet: 'Amulet' };

const SPELLS: Readonly<Record<SpellId, string>> = { [SpellId.Fireball]: 'Fireball', [SpellId.Icicles]: 'Icicles', [SpellId.Slam]: 'Slam', [SpellId.ArcaneTorrent]: 'Arcane Torrent', [SpellId.ArcaneLaser]: 'Arcane Laser', [SpellId.Slash]: 'Slash' };

/** "Talent", "New spell", where an item is worn, or the spell that is changed. */
export function kindName(id: number): string {
  const def = UPGRADES[id];
  if (def && def.spell !== null) return SPELLS[def.spell];
  if (def?.kind === 'spell') return 'New spell';
  return def?.kind === 'item' ? SLOTS[def.group as EquipmentSlot] : 'Talent';
}

export const upgradeLook = (id: number): UpgradeLook => (LOOKS as Readonly<Record<number, UpgradeLook>>)[id] ?? { name: `Upgrade ${id}`, text: '' };

/** "Swiftness ×2, Vitality", in the order they were first picked. */
export function describeBuild(build: Build): string {
  return [...new Set(build)].map((id) => {
    const n = build.filter((b) => b === id).length;
    return upgradeLook(id).name + (n > 1 ? ` ×${n}` : '');
  }).join(', ');
}
