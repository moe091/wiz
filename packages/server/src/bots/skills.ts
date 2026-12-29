export const BOT_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];
export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = 'medium';
export const isBotDifficulty = (s: unknown): s is BotDifficulty => (BOT_DIFFICULTIES as readonly unknown[]).includes(s);

/** One value per difficulty. All of them play by the same rules and stats as people. */
export type BySkill<T> = Readonly<Record<BotDifficulty, T>>;

/** Shortest wait, and how much longer it can randomly get (ticks). */
export type Wait = readonly [number, number];

/** What sets one difficulty apart from another, whatever spells they have. How well they use a spell is in its tactic (tactics/). */
export interface BotSkill {
  /** Goes by where its target was this long ago (ticks). */
  readonly reaction: number;
  /** Between attacks. */
  readonly attack: Wait;
  /** Between dashes. */
  readonly dash: Wait;
}

export const SKILLS: BySkill<BotSkill> = {
  easy: { reaction: 20, attack: [90, 90], dash: [240, 360] },
  medium: { reaction: 8, attack: [55, 75], dash: [100, 260] },
  hard: { reaction: 0, attack: [40, 60], dash: [60, 200] },
};
