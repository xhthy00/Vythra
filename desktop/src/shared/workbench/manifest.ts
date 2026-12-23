// Pure validation for the `vythra.workbench` entry a DSH bundle may declare in
// its package.json. Zero Electron/React imports so both the main process and
// the renderer can share it, and Vitest can cover every rule under Node.

import {
  DEFAULT_DSH_AGENT_PRESET_ID,
  DSH_BUILTIN_DEVELOPER_AGENT_PRESET_IDS,
} from '../dshEngine/hostConstants';

/** Only this schema version is understood; unknown versions never start. */
export const VYTHRA_WORKBENCH_SCHEMA_VERSION = 1;

/** Panel keys are namespaced so they can never collide with DSH's own keys. */
export const VYTHRA_WORKBENCH_PANEL_KEY_PREFIX = 'vythra.app.';

export const VYTHRA_WORKBENCH_MAX_PANEL_KEY_LENGTH = 128;
export const VYTHRA_WORKBENCH_MAX_AGENT_PRESET_LENGTH = 200;

export type WorkbenchIssueCode =
  | 'unsupported-schema'
  | 'entry-missing'
  | 'invalid-panel-key'
  | 'invalid-agent-preset'
  | 'reserved-agent-preset'
  | 'client-entry-unsupported'
  | 'panel-key-conflict'
  | 'agent-preset-conflict'
  | 'plugin-disabled'
  | 'plugin-error'
  | 'preset-not-found'
  | 'preset-broken'
  | 'panel-missing'
  | 'panel-foreign';

export type WorkbenchIssueField = 'panelKey' | 'agentPreset' | 'client';

export interface WorkbenchIssue {
  code: WorkbenchIssueCode;
  field?: WorkbenchIssueField;
}

export interface VythraWorkbenchDeclaration {
  schemaVersion: typeof VYTHRA_WORKBENCH_SCHEMA_VERSION;
  panelKey?: string;
  agentPreset?: string;
}

export type WorkbenchDeclarationResult =
  | { kind: 'absent' }
  | { kind: 'valid'; declaration: VythraWorkbenchDeclaration }
  | { kind: 'invalid'; issue: WorkbenchIssue };

const RESERVED_AGENT_PRESET_IDS = new Set<string>([
  DEFAULT_DSH_AGENT_PRESET_ID,
  ...DSH_BUILTIN_DEVELOPER_AGENT_PRESET_IDS,
]);

const PANEL_KEY_PATTERN = /^[a-z0-9._-]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Rejects padded strings instead of trimming them: a padded value is a mistake, not a value. */
function isExactString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

export function isValidWorkbenchPanelKey(value: unknown): value is string {
  if (!isExactString(value)) return false;
  if (value.length > VYTHRA_WORKBENCH_MAX_PANEL_KEY_LENGTH) return false;
  if (!value.startsWith(VYTHRA_WORKBENCH_PANEL_KEY_PREFIX)) return false;
  const suffix = value.slice(VYTHRA_WORKBENCH_PANEL_KEY_PREFIX.length);
  return suffix.length > 0 && PANEL_KEY_PATTERN.test(suffix);
}

export function isValidWorkbenchAgentPreset(value: unknown): value is string {
  if (!isExactString(value)) return false;
  return value.length <= VYTHRA_WORKBENCH_MAX_AGENT_PRESET_LENGTH;
}

export function isReservedWorkbenchAgentPreset(value: string): boolean {
  return RESERVED_AGENT_PRESET_IDS.has(value);
}

/**
 * Reads and validates `vythra.workbench` from one package.json object.
 * Unknown members are ignored so a later non-breaking addition cannot break
 * an installed app; an unknown `schemaVersion` is never guessed at.
 */
export function readWorkbenchDeclaration(manifest: unknown): WorkbenchDeclarationResult {
  if (!isRecord(manifest)) return { kind: 'absent' };
  const vythra = manifest.vythra;
  if (!isRecord(vythra)) return { kind: 'absent' };
  const workbench = vythra.workbench;
  if (!isRecord(workbench)) return { kind: 'absent' };

  if (workbench.schemaVersion !== VYTHRA_WORKBENCH_SCHEMA_VERSION) {
    return { kind: 'invalid', issue: { code: 'unsupported-schema' } };
  }

  const rawPanelKey = workbench.panelKey;
  const rawAgentPreset = workbench.agentPreset;
  const hasPanelKey = rawPanelKey !== undefined && rawPanelKey !== null;
  const hasAgentPreset = rawAgentPreset !== undefined && rawAgentPreset !== null;

  if (!hasPanelKey && !hasAgentPreset) {
    return { kind: 'invalid', issue: { code: 'entry-missing' } };
  }
  if (hasPanelKey && !isValidWorkbenchPanelKey(rawPanelKey)) {
    return { kind: 'invalid', issue: { code: 'invalid-panel-key', field: 'panelKey' } };
  }
  if (hasAgentPreset && !isValidWorkbenchAgentPreset(rawAgentPreset)) {
    return { kind: 'invalid', issue: { code: 'invalid-agent-preset', field: 'agentPreset' } };
  }
  if (hasAgentPreset && isReservedWorkbenchAgentPreset(rawAgentPreset as string)) {
    return { kind: 'invalid', issue: { code: 'reserved-agent-preset', field: 'agentPreset' } };
  }

  return {
    kind: 'valid',
    declaration: {
      schemaVersion: VYTHRA_WORKBENCH_SCHEMA_VERSION,
      ...(hasPanelKey ? { panelKey: rawPanelKey as string } : {}),
      ...(hasAgentPreset ? { agentPreset: rawAgentPreset as string } : {}),
    },
  };
}

/**
 * A panel app must expose its browser entry from the bundle package root, so
 * the DSH slot entry it registers carries the bundle package name and the
 * workbench embed client can prove ownership (see the embed client).
 */
export function hasPackageRootWebClient(manifest: unknown): boolean {
  if (!isRecord(manifest)) return false;
  const exportsField = manifest.exports;
  if (!isRecord(exportsField)) return false;
  const clientExport = exportsField['./client'];
  const hasClientExport = typeof clientExport === 'string'
    || (isRecord(clientExport) && typeof clientExport.default === 'string');
  if (!hasClientExport) return false;

  const dsh = manifest.dsh;
  if (!isRecord(dsh)) return false;
  const client = dsh.client;
  if (!isRecord(client)) return false;
  return typeof client.platform === 'string' && client.platform.trim().toLowerCase() === 'web';
}

export interface WorkbenchConflictCandidate {
  packageName: string;
  declaration: VythraWorkbenchDeclaration;
  /** Records that already carry an issue are reported through it, not through a conflict. */
  hasIssue: boolean;
}

/**
 * Marks every application that shares a `panelKey` or `agentPreset` with
 * another installed application. Both sides are marked: no load order may
 * silently win.
 */
export function findWorkbenchConflicts(
  candidates: readonly WorkbenchConflictCandidate[],
): Map<string, WorkbenchIssue> {
  const panelKeyOwners = new Map<string, string[]>();
  const agentPresetOwners = new Map<string, string[]>();
  for (const candidate of candidates) {
    const { panelKey, agentPreset } = candidate.declaration;
    if (panelKey) {
      panelKeyOwners.set(panelKey, [...(panelKeyOwners.get(panelKey) ?? []), candidate.packageName]);
    }
    if (agentPreset) {
      agentPresetOwners.set(agentPreset, [...(agentPresetOwners.get(agentPreset) ?? []), candidate.packageName]);
    }
  }

  const conflicts = new Map<string, WorkbenchIssue>();
  for (const candidate of candidates) {
    if (candidate.hasIssue) continue;
    const { panelKey, agentPreset } = candidate.declaration;
    if (panelKey && (panelKeyOwners.get(panelKey)?.length ?? 0) > 1) {
      conflicts.set(candidate.packageName, { code: 'panel-key-conflict', field: 'panelKey' });
      continue;
    }
    if (agentPreset && (agentPresetOwners.get(agentPreset)?.length ?? 0) > 1) {
      conflicts.set(candidate.packageName, { code: 'agent-preset-conflict', field: 'agentPreset' });
    }
  }
  return conflicts;
}
