export const ModelThinkingLevel = {
  Off: 'off',
  Minimal: 'minimal',
  Low: 'low',
  Medium: 'medium',
  High: 'high',
  XHigh: 'xhigh',
  Max: 'max',
} as const;

export type ModelThinkingLevel =
  typeof ModelThinkingLevel[keyof typeof ModelThinkingLevel];

export const OpenClawThinkingLevel = {
  Off: 'off',
  Minimal: 'minimal',
  Low: 'low',
  Medium: 'medium',
  High: 'high',
  XHigh: 'xhigh',
} as const;

export type OpenClawThinkingLevel =
  typeof OpenClawThinkingLevel[keyof typeof OpenClawThinkingLevel];

export interface ModelThinkingOption {
  level: ModelThinkingLevel;
  openclawLevel: OpenClawThinkingLevel;
}

export interface ModelThinkingConfig {
  options: ModelThinkingOption[];
  defaultLevel: ModelThinkingLevel;
}

const MODEL_THINKING_LEVEL_VALUES = new Set<string>(
  Object.values(ModelThinkingLevel),
);
const OPENCLAW_THINKING_LEVEL_VALUES = new Set<string>(
  Object.values(OpenClawThinkingLevel),
);

export const parseModelThinkingLevel = (
  value: unknown,
): ModelThinkingLevel | undefined => (
  typeof value === 'string' && MODEL_THINKING_LEVEL_VALUES.has(value)
    ? value as ModelThinkingLevel
    : undefined
);

export const parseOpenClawThinkingLevel = (
  value: unknown,
): OpenClawThinkingLevel | undefined => (
  typeof value === 'string' && OPENCLAW_THINKING_LEVEL_VALUES.has(value)
    ? value as OpenClawThinkingLevel
    : undefined
);

export const parseModelThinkingConfig = (
  value: unknown,
): ModelThinkingConfig | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const candidate = value as Record<string, unknown>;
  if (!Array.isArray(candidate.options) || candidate.options.length === 0) {
    return undefined;
  }

  const options: ModelThinkingOption[] = [];
  const seenLevels = new Set<ModelThinkingLevel>();
  const seenOpenClawLevels = new Set<OpenClawThinkingLevel>();
  for (const rawOption of candidate.options) {
    if (!rawOption || typeof rawOption !== 'object' || Array.isArray(rawOption)) {
      return undefined;
    }
    const option = rawOption as Record<string, unknown>;
    const level = parseModelThinkingLevel(option.level);
    const openclawLevel = parseOpenClawThinkingLevel(option.openclawLevel);
    if (
      !level
      || !openclawLevel
      || seenLevels.has(level)
      || seenOpenClawLevels.has(openclawLevel)
      || (level === ModelThinkingLevel.Off) !== (openclawLevel === OpenClawThinkingLevel.Off)
    ) {
      return undefined;
    }
    seenLevels.add(level);
    seenOpenClawLevels.add(openclawLevel);
    options.push({ level, openclawLevel });
  }
  if (options.length === 1 && options[0]?.level === ModelThinkingLevel.Off) {
    return undefined;
  }

  const defaultLevel = parseModelThinkingLevel(candidate.defaultLevel);
  if (!defaultLevel || !seenLevels.has(defaultLevel)) {
    return undefined;
  }

  return { options, defaultLevel };
};

export type PickerThinkingConfig = ModelThinkingConfig | (LocalReasoning & { local: true });

export const getModelThinkingLevels = (
  config: PickerThinkingConfig,
): ModelThinkingLevel[] => config.options.map(option => option.level);

export const resolveOpenClawThinkingLevel = (
  config: ModelThinkingConfig,
  level: ModelThinkingLevel,
): OpenClawThinkingLevel | undefined => (
  config.options.find(option => option.level === level)?.openclawLevel
);

export const resolveProductThinkingLevel = (
  config: ModelThinkingConfig,
  openclawLevel: OpenClawThinkingLevel,
): ModelThinkingLevel | undefined => (
  config.options.find(option => option.openclawLevel === openclawLevel)?.level
);

export type ReasoningLevel = Exclude<ModelThinkingLevel, 'off'>;
export interface LocalReasoning {
  options: { level: ReasoningLevel; apiValue: string }[];
  defaultLevel: ReasoningLevel;
}

export const reasoningLevels = Object.values(ModelThinkingLevel).filter(
  (level): level is ReasoningLevel => level !== ModelThinkingLevel.Off,
);

export function parseLocalReasoning(value?: LocalReasoning): LocalReasoning | undefined {
  if (!Array.isArray(value?.options) || !value.options.length) return;
  const seen = new Set<ReasoningLevel>();
  const options: LocalReasoning['options'] = [];
  for (const row of value.options) {
    if (!reasoningLevels.includes(row?.level) || seen.has(row.level)
      || typeof row.apiValue !== 'string' || !row.apiValue.trim()) return;
    seen.add(row.level);
    options.push({ level: row.level, apiValue: row.apiValue.trim() });
  }
  if (seen.has(value.defaultLevel)) return { options, defaultLevel: value.defaultLevel };
}

export function localThinkingMetadata(model: { supportsThinking?: boolean; reasoningLevels?: LocalReasoning }) {
  if (!model.supportsThinking) return {};
  const config = parseLocalReasoning(model.reasoningLevels);
  if (!config) return { supportsThinking: true };
  const thinkingConfig: PickerThinkingConfig = { ...config, local: true };
  return { supportsThinking: true, thinkingConfig };
}

export function localThinkingLevelMap(config: LocalReasoning) {
  const map: Partial<Record<ModelThinkingLevel, string | null>> = {};
  for (const level of Object.values(ModelThinkingLevel)) map[level] = null;
  for (const row of config.options) map[row.level] = row.apiValue;
  return map;
}
