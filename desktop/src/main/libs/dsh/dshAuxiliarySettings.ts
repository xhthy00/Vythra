import type { DshAuxiliaryChoice, DshAuxiliaryPreference, DshAuxiliaryRoute, DshAuxiliarySettings } from '../../../shared/dshEngine/auxiliarySettings';
import { isDshReportCadence } from '../../../shared/dshEngine/auxiliarySettings';
import { extractDshPluginModels, type RawDshModelCatalog } from './dshPluginModelCatalog';
import type { DshTypertClient } from './dshTypertClient';

const namespaces = {
  default: 'auxiliary-model', 'session-title': 'auxiliary-model-session-title', translation: 'auxiliary-model-translation',
  'timeline-report': 'auxiliary-model-timeline-report', 'auto-review': 'auxiliary-model-auto-review',
} as const;
const featureNamespaces = { reports: 'vythra-timeline-reports', translation: 'vythra-reasoning-translation' } as const;
type SettingsRow = { ns: string; revision: number; value?: {
  model?: unknown; reasoningEffort?: unknown; reportsEnabled?: unknown; provider?: unknown; targetLanguage?: unknown;
  intervalMs?: number; rollupFactors?: number[];
} };
type SettingsView = { writable: boolean; namespaces: SettingsRow[] };

function reportPeriods(value: SettingsRow['value']): number[] {
  const periods = [value?.intervalMs ?? 900_000];
  for (const factor of value?.rollupFactors ?? [4, 4]) {
    periods.push(Math.round(periods[periods.length - 1] * factor));
  }
  return isDshReportCadence(periods) ? periods : [900_000, 3_600_000, 14_400_000];
}

function route(value: unknown): DshAuxiliaryRoute | null {
  if (!value || typeof value !== 'object') return null;
  const { provider, model } = value as Partial<DshAuxiliaryRoute>;
  return typeof provider === 'string' && provider.length > 0 && provider.length <= 256
    && typeof model === 'string' && model.length > 0 && model.length <= 512 ? { provider, model } : null;
}

function preference(row: SettingsRow, fallback: DshAuxiliaryChoice): DshAuxiliaryPreference {
  const value = row.value?.model;
  const policy = row.ns !== namespaces.default && (value === 'primary' || value === 'auxiliary') ? value : fallback;
  const effort = row.value?.reasoningEffort;
  return { revision: row.revision, model: route(value) ?? policy, reasoningEffort: typeof effort === 'string' ? effort : null };
}

export async function readDshAuxiliarySettings(client: Pick<DshTypertClient, 'call'>, checkAccess?: () => void): Promise<DshAuxiliarySettings> {
  const signal = AbortSignal.timeout(8_000);
  const [settings, catalog] = await Promise.all([
    client.call<SettingsView>('settings/describe', {}, signal, checkAccess),
    client.call<RawDshModelCatalog & {
      default?: unknown; auxiliaryAutomatic?: unknown; routableProviders?: string[];
      auxiliarySlots?: Array<{ id: string; settingsNs: string; defaultModel: 'primary' | 'auxiliary' }>;
    }>('models/catalog', {}, signal, checkAccess),
  ]);
  checkAccess?.();
  const shared = settings.namespaces.find(row => row.ns === namespaces.default);
  if (!shared) throw new Error('DSH auxiliary settings are unavailable');
  const titleSlot = catalog.auxiliarySlots?.find(slot => slot.id === 'session-title' && slot.settingsNs === namespaces['session-title']);
  const title = titleSlot && settings.namespaces.find(row => row.ns === titleSlot.settingsNs);
  const tasks: DshAuxiliarySettings['tasks'] = {};
  for (const id of ['translation', 'timeline-report', 'auto-review'] as const) {
    const slot = catalog.auxiliarySlots?.find(entry => entry.id === id && entry.settingsNs === namespaces[id]);
    const row = slot && settings.namespaces.find(entry => entry.ns === slot.settingsNs);
    if (slot && row) tasks[id] = preference(row, slot.defaultModel);
  }
  const reports = settings.namespaces.find(row => row.ns === featureNamespaces.reports);
  const translation = settings.namespaces.find(row => row.ns === featureNamespaces.translation);
  const provider = translation?.value?.provider;
  const routable = catalog.routableProviders && new Set(catalog.routableProviders);
  const { models } = extractDshPluginModels(catalog, new Set(), { excludedBuiltInProviderIds: new Set() });
  const primary = route(catalog.default);
  return {
    writable: settings.writable,
    default: preference(shared, 'automatic'),
    title: title && titleSlot ? preference(title, titleSlot.defaultModel) : null,
    tasks,
    reportSettings: reports ? { revision: reports.revision, enabled: reports.value?.reportsEnabled === true, periods: reportPeriods(reports.value) } : null,
    translationSettings: translation ? {
      revision: translation.revision, provider: provider === 'google' || provider === 'llm' ? provider : 'bing',
      targetLanguage: typeof translation.value?.targetLanguage === 'string' ? translation.value.targetLanguage : 'auto',
    } : null,
    primary,
    automatic: catalog.auxiliaryAutomatic === 'primary' ? primary : route(catalog.auxiliaryAutomatic),
    models: models.filter(model => !routable || routable.has(model.providerId)).map(model => ({
      provider: model.providerId, model: model.id, label: `${model.name} · ${model.providerName}`, efforts: model.reasoningEfforts ?? [],
    })),
  };
}

export async function writeDshAuxiliaryPreference(client: Pick<DshTypertClient, 'call'>, input: unknown, checkAccess?: () => void): Promise<void> {
  if (!input || typeof input !== 'object') throw new Error('Invalid DSH auxiliary setting');
  const { row, revision, model, reasoningEffort } = input as Record<string, unknown>;
  if ((row !== 'default' && row !== 'session-title' && row !== 'translation' && row !== 'timeline-report' && row !== 'auto-review')
    || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0
    || ('model' in input) === ('reasoningEffort' in input)) throw new Error('Invalid DSH auxiliary setting');
  const ops: Array<{ op: 'set'; path: string[]; value: DshAuxiliaryChoice | string } | { op: 'unset'; path: string[] }> = [];
  if ('model' in input) {
    const policy = row === 'default' ? model === 'automatic' : model === 'primary' || model === 'auxiliary';
    const choice = policy ? model as DshAuxiliaryChoice : route(model);
    if (!choice) throw new Error('Invalid DSH auxiliary model');
    ops.push({ op: 'set', path: ['model'], value: choice }, { op: 'unset', path: ['reasoningEffort'] });
  } else if (typeof reasoningEffort === 'string' && reasoningEffort.length > 0 && reasoningEffort.length <= 128) {
    ops.push({ op: 'set', path: ['reasoningEffort'], value: reasoningEffort });
  } else if (reasoningEffort === null) {
    ops.push({ op: 'unset', path: ['reasoningEffort'] });
  } else {
    throw new Error('Invalid DSH auxiliary reasoning effort');
  }
  await client.call('settings/mutate', { ns: namespaces[row], expectedRevision: revision, ops }, AbortSignal.timeout(8_000), checkAccess);
}

export async function writeDshAuxiliaryFeature(client: Pick<DshTypertClient, 'call'>, input: unknown, checkAccess: () => void): Promise<void> {
  if (!input || typeof input !== 'object') throw new Error('Invalid DSH auxiliary feature setting');
  const { kind, revision, enabled, provider, targetLanguage, periods } = input as Record<string, unknown>;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) throw new Error('Invalid DSH settings revision');
  if (kind === 'reports' && typeof enabled === 'boolean') {
    await client.call('settings/mutate', { ns: featureNamespaces.reports, expectedRevision: revision,
      ops: [{ op: 'set', path: ['reportsEnabled'], value: enabled }] }, AbortSignal.timeout(8_000), checkAccess);
  } else if (kind === 'reports-cadence' && isDshReportCadence(periods)) {
    await client.call('settings/mutate', { ns: featureNamespaces.reports, expectedRevision: revision, ops: [
      { op: 'set', path: ['intervalMs'], value: periods[0] },
      { op: 'set', path: ['rollupFactors'], value: periods.slice(1).map((period, index) => period / periods[index]) },
    ] }, AbortSignal.timeout(8_000), checkAccess);
  } else if (kind === 'translation' && (provider === 'bing' || provider === 'google' || provider === 'llm')) {
    await client.call('settings/mutate', { ns: featureNamespaces.translation, expectedRevision: revision,
      ops: [{ op: 'set', path: ['provider'], value: provider }] }, AbortSignal.timeout(8_000), checkAccess);
  } else if (kind === 'translation-language' && typeof targetLanguage === 'string'
    && /^(?:auto|[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,2})$/.test(targetLanguage)) {
    await client.call('settings/mutate', { ns: featureNamespaces.translation, expectedRevision: revision,
      ops: [{ op: 'set', path: ['targetLanguage'], value: targetLanguage }] }, AbortSignal.timeout(8_000), checkAccess);
  } else {
    throw new Error('Invalid DSH auxiliary feature setting');
  }
}
