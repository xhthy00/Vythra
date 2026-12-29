export type DshAuxiliaryRoute = { provider: string; model: string };
export type DshAuxiliaryChoice = DshAuxiliaryRoute | 'automatic' | 'auxiliary' | 'primary';
export type DshAuxiliaryRowId = 'default' | 'session-title' | 'translation' | 'timeline-report' | 'auto-review';
export type DshTranslationProvider = 'bing' | 'google' | 'llm';
export const DSH_TRANSLATION_PREFERENCES_CHANGED = 'dsh:translation-preferences-changed';

export interface DshAuxiliaryPreference {
  revision: number;
  model: DshAuxiliaryChoice;
  reasoningEffort: string | null;
}

export interface DshAuxiliarySettings {
  writable: boolean;
  default: DshAuxiliaryPreference;
  title: DshAuxiliaryPreference | null;
  tasks: Partial<Record<Exclude<DshAuxiliaryRowId, 'default' | 'session-title'>, DshAuxiliaryPreference>>;
  reportSettings: { revision: number; enabled: boolean; periods: number[] } | null;
  translationSettings: { revision: number; provider: DshTranslationProvider; targetLanguage: string } | null;
  models: Array<DshAuxiliaryRoute & { label: string; efforts: Array<{ id: string; name?: string }> }>;
  primary: DshAuxiliaryRoute | null;
  automatic: DshAuxiliaryRoute | null;
}

export type DshAuxiliaryEdit = { row: DshAuxiliaryRowId; revision: number } & (
  { model: DshAuxiliaryChoice } | { reasoningEffort: string | null }
);

export type DshAuxiliaryFeatureEdit = { revision: number } & (
  { kind: 'reports'; enabled: boolean } | { kind: 'reports-cadence'; periods: number[] }
  | { kind: 'translation'; provider: DshTranslationProvider } | { kind: 'translation-language'; targetLanguage: string }
);

export const DSH_TIMELINE_MINUTE_MS = 60_000;

export function isDshReportCadence(periods: unknown): periods is number[] {
  const day = 24 * 60 * DSH_TIMELINE_MINUTE_MS;
  return Array.isArray(periods) && periods.length >= 1 && periods.length <= 5 && periods[0] <= day
    && Array.from(periods).every((period, index) => Number.isSafeInteger(period)
      && period >= DSH_TIMELINE_MINUTE_MS && period <= 7 * day && period > (periods[index - 1] ?? 0));
}

export interface DshDesktopReport {
  id: string;
  level: number;
  start: number;
  end: number;
  children?: string[];
  toolCount?: number;
  policy?: string;
  workMs?: number;
  summary: { progress: string[]; uncertainties: string[]; userActions: string[] };
}

export interface DshApprovalAdvice {
  risk: 'low' | 'medium' | 'high';
  decision: 'allow' | 'deny';
  reason?: string;
}
