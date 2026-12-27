import { UpgradeId, type Build } from '@wiz/sim';

/** What players read about an upgrade. What it does is in the sim's UPGRADES. */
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
};

export const upgradeLook = (id: number): UpgradeLook => (LOOKS as Readonly<Record<number, UpgradeLook>>)[id] ?? { name: `Upgrade ${id}`, text: '' };

/** "Swiftness ×2, Vitality", in the order they were first picked. */
export function describeBuild(build: Build): string {
  return [...new Set(build)].map((id) => {
    const n = build.filter((b) => b === id).length;
    return upgradeLook(id).name + (n > 1 ? ` ×${n}` : '');
  }).join(', ');
}
