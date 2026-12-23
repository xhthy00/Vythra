import { describe, expect, test } from 'vitest';

import {
  findWorkbenchConflicts,
  hasPackageRootWebClient,
  isValidWorkbenchAgentPreset,
  isValidWorkbenchPanelKey,
  readWorkbenchDeclaration,
  VYTHRA_WORKBENCH_MAX_AGENT_PRESET_LENGTH,
  VYTHRA_WORKBENCH_MAX_PANEL_KEY_LENGTH,
  VYTHRA_WORKBENCH_PANEL_KEY_PREFIX,
} from './manifest';

function manifestWithWorkbench(workbench: unknown, extra: Record<string, unknown> = {}): unknown {
  return { name: '@acme/app', vythra: { workbench }, ...extra };
}

function webClientManifest(overrides: Record<string, unknown> = {}): unknown {
  return {
    name: '@acme/app',
    exports: { './client': './client.js' },
    dsh: { client: { platform: 'web' } },
    ...overrides,
  };
}

describe('readWorkbenchDeclaration', () => {
  test('reports absent for manifests without a workbench block', () => {
    expect(readWorkbenchDeclaration(undefined)).toEqual({ kind: 'absent' });
    expect(readWorkbenchDeclaration(null)).toEqual({ kind: 'absent' });
    expect(readWorkbenchDeclaration([])).toEqual({ kind: 'absent' });
    expect(readWorkbenchDeclaration({ name: '@acme/app' })).toEqual({ kind: 'absent' });
    expect(readWorkbenchDeclaration({ vythra: {} })).toEqual({ kind: 'absent' });
    expect(readWorkbenchDeclaration({ vythra: { workbench: null } })).toEqual({ kind: 'absent' });
    expect(readWorkbenchDeclaration({ vythra: [] })).toEqual({ kind: 'absent' });
  });

  test('accepts a panel entry, a conversation entry, and both', () => {
    expect(readWorkbenchDeclaration(manifestWithWorkbench({
      schemaVersion: 1,
      panelKey: 'vythra.app.contract-review',
    }))).toEqual({
      kind: 'valid',
      declaration: { schemaVersion: 1, panelKey: 'vythra.app.contract-review' },
    });

    expect(readWorkbenchDeclaration(manifestWithWorkbench({
      schemaVersion: 1,
      agentPreset: 'contract-review',
    }))).toEqual({
      kind: 'valid',
      declaration: { schemaVersion: 1, agentPreset: 'contract-review' },
    });

    expect(readWorkbenchDeclaration(manifestWithWorkbench({
      schemaVersion: 1,
      panelKey: 'vythra.app.contract-review',
      agentPreset: 'contract-review',
    }))).toEqual({
      kind: 'valid',
      declaration: {
        schemaVersion: 1,
        panelKey: 'vythra.app.contract-review',
        agentPreset: 'contract-review',
      },
    });
  });

  test('ignores unknown members so later additions stay compatible', () => {
    expect(readWorkbenchDeclaration(manifestWithWorkbench({
      schemaVersion: 1,
      panelKey: 'vythra.app.contract-review',
      futureField: { anything: true },
    }))).toEqual({
      kind: 'valid',
      declaration: { schemaVersion: 1, panelKey: 'vythra.app.contract-review' },
    });
  });

  test('refuses an unknown or missing schema version instead of guessing', () => {
    for (const schemaVersion of [undefined, null, 2, '1', 1.5, true]) {
      expect(readWorkbenchDeclaration(manifestWithWorkbench({
        schemaVersion,
        panelKey: 'vythra.app.contract-review',
      }))).toEqual({ kind: 'invalid', issue: { code: 'unsupported-schema' } });
    }
  });

  test('requires at least one entry', () => {
    expect(readWorkbenchDeclaration(manifestWithWorkbench({ schemaVersion: 1 })))
      .toEqual({ kind: 'invalid', issue: { code: 'entry-missing' } });
    expect(readWorkbenchDeclaration(manifestWithWorkbench({ schemaVersion: 1, panelKey: null, agentPreset: null })))
      .toEqual({ kind: 'invalid', issue: { code: 'entry-missing' } });
  });

  test('rejects malformed panel keys without trimming them', () => {
    const invalid = [
      '',
      ' ',
      ' vythra.app.contract-review',
      'vythra.app.contract-review ',
      'vythra.app.',
      'contract-review',
      'vythra.app.Contract-Review',
      'vythra.app.contract review',
      'vythra.app.contract/review',
      `${VYTHRA_WORKBENCH_PANEL_KEY_PREFIX}${'a'.repeat(VYTHRA_WORKBENCH_MAX_PANEL_KEY_LENGTH)}`,
      42,
      {},
    ];
    for (const panelKey of invalid) {
      expect(readWorkbenchDeclaration(manifestWithWorkbench({ schemaVersion: 1, panelKey })))
        .toEqual({ kind: 'invalid', issue: { code: 'invalid-panel-key', field: 'panelKey' } });
    }
  });

  test('rejects malformed and reserved agent presets', () => {
    for (const agentPreset of ['', ' ', ' contract-review', 'contract-review ', 'a'.repeat(VYTHRA_WORKBENCH_MAX_AGENT_PRESET_LENGTH + 1), 7]) {
      expect(readWorkbenchDeclaration(manifestWithWorkbench({ schemaVersion: 1, agentPreset })))
        .toEqual({ kind: 'invalid', issue: { code: 'invalid-agent-preset', field: 'agentPreset' } });
    }
    for (const agentPreset of ['lobsterai', 'standard', 'ptc', 'minimal', 'cordis']) {
      expect(readWorkbenchDeclaration(manifestWithWorkbench({ schemaVersion: 1, agentPreset })))
        .toEqual({ kind: 'invalid', issue: { code: 'reserved-agent-preset', field: 'agentPreset' } });
    }
  });

  test('reports the panel key problem first when both entries are present', () => {
    expect(readWorkbenchDeclaration(manifestWithWorkbench({
      schemaVersion: 1,
      panelKey: 'nope',
      agentPreset: 'lobsterai',
    }))).toEqual({ kind: 'invalid', issue: { code: 'invalid-panel-key', field: 'panelKey' } });
  });
});

describe('entry validators', () => {
  test('panel keys stay inside the namespace alphabet', () => {
    expect(isValidWorkbenchPanelKey('vythra.app.a-b_c.d')).toBe(true);
    expect(isValidWorkbenchPanelKey('vythra.app.')).toBe(false);
    expect(isValidWorkbenchPanelKey('vythra.app.中文')).toBe(false);
  });

  test('agent presets are length-bounded plain ids', () => {
    expect(isValidWorkbenchAgentPreset('contract-review')).toBe(true);
    expect(isValidWorkbenchAgentPreset('a'.repeat(VYTHRA_WORKBENCH_MAX_AGENT_PRESET_LENGTH))).toBe(true);
  });
});

describe('hasPackageRootWebClient', () => {
  test('accepts a root ./client export with a web platform declaration', () => {
    expect(hasPackageRootWebClient(webClientManifest())).toBe(true);
    expect(hasPackageRootWebClient(webClientManifest({
      exports: { './client': { default: './client.js' } },
    }))).toBe(true);
    expect(hasPackageRootWebClient(webClientManifest({
      dsh: { client: { platform: 'WEB' } },
    }))).toBe(true);
  });

  test('rejects manifests without a root client entry or web platform', () => {
    expect(hasPackageRootWebClient(undefined)).toBe(false);
    expect(hasPackageRootWebClient({ name: '@acme/app' })).toBe(false);
    expect(hasPackageRootWebClient(webClientManifest({ exports: {} }))).toBe(false);
    expect(hasPackageRootWebClient(webClientManifest({ exports: { './client': 42 } }))).toBe(false);
    expect(hasPackageRootWebClient(webClientManifest({ dsh: {} }))).toBe(false);
    expect(hasPackageRootWebClient(webClientManifest({ dsh: { client: { platform: 'node' } } }))).toBe(false);
  });
});

describe('findWorkbenchConflicts', () => {
  const declaration = (panelKey?: string, agentPreset?: string) => ({
    schemaVersion: 1 as const,
    ...(panelKey ? { panelKey } : {}),
    ...(agentPreset ? { agentPreset } : {}),
  });

  test('marks both sides of a shared panel key and leaves others alone', () => {
    const conflicts = findWorkbenchConflicts([
      { packageName: '@acme/a', declaration: declaration('vythra.app.shared'), hasIssue: false },
      { packageName: '@acme/b', declaration: declaration('vythra.app.shared'), hasIssue: false },
      { packageName: '@acme/c', declaration: declaration('vythra.app.other'), hasIssue: false },
    ]);
    expect(conflicts.get('@acme/a')).toEqual({ code: 'panel-key-conflict', field: 'panelKey' });
    expect(conflicts.get('@acme/b')).toEqual({ code: 'panel-key-conflict', field: 'panelKey' });
    expect(conflicts.has('@acme/c')).toBe(false);
  });

  test('marks both sides of a shared agent preset', () => {
    const conflicts = findWorkbenchConflicts([
      { packageName: '@acme/a', declaration: declaration(undefined, 'shared'), hasIssue: false },
      { packageName: '@acme/b', declaration: declaration(undefined, 'shared'), hasIssue: false },
    ]);
    expect(conflicts.get('@acme/a')).toEqual({ code: 'agent-preset-conflict', field: 'agentPreset' });
    expect(conflicts.get('@acme/b')).toEqual({ code: 'agent-preset-conflict', field: 'agentPreset' });
  });

  test('does not add a conflict to a record that already reports an issue', () => {
    const conflicts = findWorkbenchConflicts([
      { packageName: '@acme/a', declaration: declaration('vythra.app.shared'), hasIssue: true },
      { packageName: '@acme/b', declaration: declaration('vythra.app.shared'), hasIssue: false },
    ]);
    expect(conflicts.has('@acme/a')).toBe(false);
    expect(conflicts.get('@acme/b')).toEqual({ code: 'panel-key-conflict', field: 'panelKey' });
  });
});
