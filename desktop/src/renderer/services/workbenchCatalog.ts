// Pure view model for the Vythra workbench catalog. No services, no store, no
// DOM: every rule is covered by Vitest under Node.

import type { WorkbenchIssue, WorkbenchIssueCode } from '../../shared/workbench/manifest';
import type { WorkbenchApplicationRecord } from '../../shared/workbench/types';
import { pickWorkbenchLocalizedText } from './workbench';

export interface WorkbenchPresetInfo {
  id: string;
  broken?: string;
}

export type WorkbenchActionState =
  | { kind: 'available' }
  | { kind: 'checking' }
  | { kind: 'blocked'; reason: WorkbenchIssueCode };

export type WorkbenchAppStatus = 'ready' | 'disabled' | 'attention';

export interface WorkbenchAppItem {
  packageName: string;
  title: string;
  description?: string;
  icon?: string;
  version?: string;
  /** Declared DSH main panel key; absent for conversation-only applications. */
  panelKey?: string;
  /** Declared DSH agent preset id; absent for panel-only applications. */
  agentPreset?: string;
  status: WorkbenchAppStatus;
  issue?: WorkbenchIssue;
  /** `null` when the application declares no panel entry. */
  panel: WorkbenchActionState | null;
  /** `null` when the application declares no agent preset. */
  conversation: WorkbenchActionState | null;
}

export interface WorkbenchPanelFailure {
  packageName: string;
  code: 'panel-missing' | 'panel-foreign';
}

export interface BuildWorkbenchCatalogOptions {
  records: readonly WorkbenchApplicationRecord[];
  /** `null` while the DSH preset roster has not been read yet. */
  presets: readonly WorkbenchPresetInfo[] | null;
  language: 'zh' | 'en';
  /** Terminal panel failure reported by the embed host for one application. */
  panelFailure?: WorkbenchPanelFailure | null;
}

function baseBlockReason(record: WorkbenchApplicationRecord): WorkbenchIssueCode | null {
  if (record.issue) return record.issue.code;
  if (record.pluginErrorCode) return 'plugin-error';
  if (!record.enabled) return 'plugin-disabled';
  return null;
}

export function buildWorkbenchCatalog(options: BuildWorkbenchCatalogOptions): WorkbenchAppItem[] {
  const { records, presets, language, panelFailure } = options;

  return records.map((record) => {
    const baseReason = baseBlockReason(record);
    const failure = panelFailure && panelFailure.packageName === record.packageName
      ? panelFailure.code
      : null;

    let panel: WorkbenchActionState | null = null;
    if (record.declaration?.panelKey) {
      if (baseReason) panel = { kind: 'blocked', reason: baseReason };
      else if (failure) panel = { kind: 'blocked', reason: failure };
      else panel = { kind: 'available' };
    }

    let conversation: WorkbenchActionState | null = null;
    const declaredPreset = record.declaration?.agentPreset;
    if (declaredPreset) {
      if (baseReason) {
        conversation = { kind: 'blocked', reason: baseReason };
      } else if (presets === null) {
        conversation = { kind: 'checking' };
      } else {
        const match = presets.find(preset => preset.id === declaredPreset);
        if (!match) conversation = { kind: 'blocked', reason: 'preset-not-found' };
        else if (match.broken) conversation = { kind: 'blocked', reason: 'preset-broken' };
        else conversation = { kind: 'available' };
      }
    }

    const status: WorkbenchAppStatus = record.issue || record.pluginErrorCode || failure
      ? 'attention'
      : record.enabled ? 'ready' : 'disabled';

    const title = pickWorkbenchLocalizedText(record.title, language) ?? record.packageName;
    const description = pickWorkbenchLocalizedText(record.description, language);

    return {
      packageName: record.packageName,
      title,
      ...(description ? { description } : {}),
      ...(record.icon ? { icon: record.icon } : {}),
      ...(record.version ? { version: record.version } : {}),
      ...(record.declaration?.panelKey ? { panelKey: record.declaration.panelKey } : {}),
      ...(record.declaration?.agentPreset ? { agentPreset: record.declaration.agentPreset } : {}),
      status,
      ...(record.issue ? { issue: record.issue } : {}),
      panel,
      conversation,
    };
  });
}

/**
 * Package names the workbench actually serves: a usable declaration. A
 * malformed declaration keeps its legacy plugin behaviour instead.
 */
export function collectWorkbenchAppNames(records: readonly WorkbenchApplicationRecord[]): string[] {
  return records
    .filter(record => !!record.declaration && !record.issue)
    .map(record => record.packageName);
}

export function partitionWorkbenchItems(items: readonly WorkbenchAppItem[]): {
  ready: WorkbenchAppItem[];
  disabled: WorkbenchAppItem[];
  attention: WorkbenchAppItem[];
} {
  return {
    ready: items.filter(item => item.status === 'ready'),
    disabled: items.filter(item => item.status === 'disabled'),
    attention: items.filter(item => item.status === 'attention'),
  };
}
