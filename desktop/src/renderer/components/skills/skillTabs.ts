// Open local skills first. The marketplace loads only when explicitly selected.
export const SkillTab = {
  Mine: 'mine',
  Marketplace: 'marketplace',
  BuiltIn: 'builtIn',
} as const;
export type SkillTab = typeof SkillTab[keyof typeof SkillTab];

export const SKILL_TAB_ORDER: readonly SkillTab[] = [SkillTab.BuiltIn, SkillTab.Mine, SkillTab.Marketplace];

export const SKILL_TAB_LABEL_KEYS: Record<SkillTab, string> = {
  [SkillTab.Mine]: 'skillGroupMine',
  [SkillTab.Marketplace]: 'skillMarketplace',
  [SkillTab.BuiltIn]: 'skillGroupBuiltIn',
};
