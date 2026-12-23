import { describe, expect, test } from 'vitest';

import type { WorkbenchApplicationRecord } from '../../shared/workbench/types';
import {
  buildWorkbenchCatalog,
  collectWorkbenchAppNames,
  partitionWorkbenchItems,
} from './workbenchCatalog';

function record(overrides: Partial<WorkbenchApplicationRecord> = {}): WorkbenchApplicationRecord {
  return {
    packageName: '@acme/app',
    enabled: true,
    declaration: { schemaVersion: 1, panelKey: 'vythra.app.app' },
    ...overrides,
  };
}

const presets = [{ id: 'contract-review' }];

describe('buildWorkbenchCatalog', () => {
  test('offers the panel action for a ready panel application', () => {
    const [item] = buildWorkbenchCatalog({
      records: [record({ version: '1.0.0', title: { zh: '合同审查', en: 'Contract review' } })],
      presets,
      language: 'zh',
    });

    expect(item).toEqual({
      packageName: '@acme/app',
      title: '合同审查',
      version: '1.0.0',
      panelKey: 'vythra.app.app',
      status: 'ready',
      panel: { kind: 'available' },
      conversation: null,
    });
  });

  test('falls back to the package name and the other language', () => {
    const [withoutTitle] = buildWorkbenchCatalog({ records: [record()], presets, language: 'zh' });
    expect(withoutTitle.title).toBe('@acme/app');

    const [englishFallback] = buildWorkbenchCatalog({
      records: [record({ title: { en: 'Contract review' }, description: { en: 'Reviews contracts' } })],
      presets,
      language: 'zh',
    });
    expect(englishFallback.title).toBe('Contract review');
    expect(englishFallback.description).toBe('Reviews contracts');
  });

  test('keeps a disabled application visible and blocks both actions', () => {
    const [item] = buildWorkbenchCatalog({
      records: [record({ enabled: false, declaration: { schemaVersion: 1, panelKey: 'vythra.app.app', agentPreset: 'contract-review' } })],
      presets,
      language: 'en',
    });

    expect(item.status).toBe('disabled');
    expect(item.panel).toEqual({ kind: 'blocked', reason: 'plugin-disabled' });
    expect(item.conversation).toEqual({ kind: 'blocked', reason: 'plugin-disabled' });
  });

  test('reports a declaration issue as needing attention', () => {
    const [item] = buildWorkbenchCatalog({
      records: [{ packageName: '@acme/bad', enabled: true, issue: { code: 'invalid-panel-key', field: 'panelKey' } }],
      presets,
      language: 'en',
    });

    expect(item.status).toBe('attention');
    expect(item.issue).toEqual({ code: 'invalid-panel-key', field: 'panelKey' });
    expect(item.panel).toBeNull();
    expect(item.conversation).toBeNull();
  });

  test('surfaces a plugin load error without reinterpreting it', () => {
    const [item] = buildWorkbenchCatalog({
      records: [record({ pluginErrorCode: 'incompatible-version' })],
      presets,
      language: 'en',
    });

    expect(item.status).toBe('attention');
    expect(item.panel).toEqual({ kind: 'blocked', reason: 'plugin-error' });
  });

  test('checks the preset roster only for the conversation action', () => {
    const app = record({ declaration: { schemaVersion: 1, panelKey: 'vythra.app.app', agentPreset: 'contract-review' } });

    const [checking] = buildWorkbenchCatalog({ records: [app], presets: null, language: 'en' });
    expect(checking.panel).toEqual({ kind: 'available' });
    expect(checking.conversation).toEqual({ kind: 'checking' });

    const [missing] = buildWorkbenchCatalog({ records: [app], presets: [], language: 'en' });
    expect(missing.panel).toEqual({ kind: 'available' });
    expect(missing.conversation).toEqual({ kind: 'blocked', reason: 'preset-not-found' });

    const [broken] = buildWorkbenchCatalog({
      records: [app],
      presets: [{ id: 'contract-review', broken: 'activation failed' }],
      language: 'en',
    });
    expect(broken.conversation).toEqual({ kind: 'blocked', reason: 'preset-broken' });

    const [ready] = buildWorkbenchCatalog({ records: [app], presets, language: 'en' });
    expect(ready.conversation).toEqual({ kind: 'available' });
  });

  test('offers only the conversation action for a preset-only application', () => {
    const [item] = buildWorkbenchCatalog({
      records: [record({ declaration: { schemaVersion: 1, agentPreset: 'contract-review' } })],
      presets,
      language: 'en',
    });

    expect(item.panel).toBeNull();
    expect(item.panelKey).toBeUndefined();
    expect(item.agentPreset).toBe('contract-review');
    expect(item.conversation).toEqual({ kind: 'available' });
  });

  test('blocks the panel of the application that reported a runtime failure', () => {
    const items = buildWorkbenchCatalog({
      records: [record(), record({ packageName: '@acme/other' })],
      presets,
      language: 'en',
      panelFailure: { packageName: '@acme/app', code: 'panel-foreign' },
    });

    expect(items[0].status).toBe('attention');
    expect(items[0].panel).toEqual({ kind: 'blocked', reason: 'panel-foreign' });
    expect(items[1].panel).toEqual({ kind: 'available' });
  });
});

describe('partitionWorkbenchItems', () => {
  test('groups items by status without reordering inside a group', () => {
    const items = buildWorkbenchCatalog({
      records: [
        record({ packageName: '@acme/a' }),
        record({ packageName: '@acme/b', enabled: false }),
        record({ packageName: '@acme/c', issue: { code: 'entry-missing' } }),
        record({ packageName: '@acme/d' }),
      ],
      presets,
      language: 'en',
    });

    const groups = partitionWorkbenchItems(items);
    expect(groups.ready.map(item => item.packageName)).toEqual(['@acme/a', '@acme/d']);
    expect(groups.disabled.map(item => item.packageName)).toEqual(['@acme/b']);
    expect(groups.attention.map(item => item.packageName)).toEqual(['@acme/c']);
  });
});

describe('collectWorkbenchAppNames', () => {
  test('returns only applications with a usable declaration', () => {
    expect(collectWorkbenchAppNames([
      record({ packageName: '@acme/a' }),
      record({ packageName: '@acme/b', issue: { code: 'client-entry-unsupported', field: 'client' } }),
      { packageName: '@acme/c', enabled: true },
      record({ packageName: '@acme/d', enabled: false }),
    ])).toEqual(['@acme/a', '@acme/d']);
  });
});
