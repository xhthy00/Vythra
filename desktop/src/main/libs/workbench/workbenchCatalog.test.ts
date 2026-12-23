import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, test } from 'vitest';

import {
  buildWorkbenchApplications,
  resolveInstalledPackageDir,
  type WorkbenchCandidate,
} from './workbenchCatalog';

const tempDirs: string[] = [];

function createProfile(): string {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vythra-workbench-'));
  tempDirs.push(profileDir);
  fs.mkdirSync(path.join(profileDir, 'node_modules'), { recursive: true });
  return profileDir;
}

function writePackage(profileDir: string, packageName: string, manifest: unknown): void {
  const dir = path.join(profileDir, 'node_modules', ...packageName.split('/'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest, null, 2));
}

function candidate(packageName: string, overrides: Partial<WorkbenchCandidate> = {}): WorkbenchCandidate {
  return { packageName, enabled: true, ...overrides };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('resolveInstalledPackageDir', () => {
  test('resolves plain and scoped names inside the profile node_modules', () => {
    const profileDir = createProfile();
    expect(resolveInstalledPackageDir(profileDir, 'app')).toBe(path.join(profileDir, 'node_modules', 'app'));
    expect(resolveInstalledPackageDir(profileDir, '@acme/app')).toBe(path.join(profileDir, 'node_modules', '@acme', 'app'));
    // Legacy npm names may contain upper-case letters; they must not be dropped.
    expect(resolveInstalledPackageDir(profileDir, 'LegacyApp')).toBe(path.join(profileDir, 'node_modules', 'LegacyApp'));
  });

  test('refuses names that could escape the profile', () => {
    const profileDir = createProfile();
    for (const name of ['', '../escape', '..', 'a/../../escape', '/absolute', 'has space', 'a\\b', 'a/b/c', '@', '@scope/']) {
      expect(resolveInstalledPackageDir(profileDir, name)).toBeNull();
    }
  });
});

describe('buildWorkbenchApplications', () => {
  test('drops bundles without a workbench declaration', () => {
    const profileDir = createProfile();
    writePackage(profileDir, '@acme/plain', { name: '@acme/plain' });
    writePackage(profileDir, '@acme/broken-json', 'not json');

    expect(buildWorkbenchApplications({
      candidates: [candidate('@acme/plain'), candidate('@acme/broken-json'), candidate('@acme/missing')],
      profileDir,
    })).toEqual([]);
  });

  test('returns a panel application with its declaration and metadata', () => {
    const profileDir = createProfile();
    writePackage(profileDir, '@acme/app', {
      name: '@acme/app',
      exports: { './client': './client.js' },
      dsh: { client: { platform: 'web' } },
      vythra: { workbench: { schemaVersion: 1, panelKey: 'vythra.app.app' } },
    });

    expect(buildWorkbenchApplications({
      candidates: [candidate('@acme/app', {
        version: '1.2.0',
        title: { zh: '合同审查', en: 'Contract review' },
        description: { en: 'Reviews contracts' },
        icon: 'data:image/svg+xml;base64,AAA',
      })],
      profileDir,
    })).toEqual([{
      packageName: '@acme/app',
      enabled: true,
      version: '1.2.0',
      title: { zh: '合同审查', en: 'Contract review' },
      description: { en: 'Reviews contracts' },
      icon: 'data:image/svg+xml;base64,AAA',
      declaration: { schemaVersion: 1, panelKey: 'vythra.app.app' },
    }]);
  });

  test('keeps installed but disabled applications visible', () => {
    const profileDir = createProfile();
    writePackage(profileDir, '@acme/app', {
      name: '@acme/app',
      vythra: { workbench: { schemaVersion: 1, agentPreset: 'contract-review' } },
    });

    const [record] = buildWorkbenchApplications({
      candidates: [candidate('@acme/app', { enabled: false })],
      profileDir,
    });
    expect(record.enabled).toBe(false);
    expect(record.declaration).toEqual({ schemaVersion: 1, agentPreset: 'contract-review' });
  });

  test('reports an invalid declaration instead of failing the catalog', () => {
    const profileDir = createProfile();
    writePackage(profileDir, '@acme/bad', {
      name: '@acme/bad',
      vythra: { workbench: { schemaVersion: 1, panelKey: 'nope' } },
    });
    writePackage(profileDir, '@acme/good', {
      name: '@acme/good',
      vythra: { workbench: { schemaVersion: 1, agentPreset: 'good-preset' } },
    });

    expect(buildWorkbenchApplications({
      candidates: [candidate('@acme/bad'), candidate('@acme/good')],
      profileDir,
    })).toEqual([
      {
        packageName: '@acme/bad',
        enabled: true,
        issue: { code: 'invalid-panel-key', field: 'panelKey' },
      },
      {
        packageName: '@acme/good',
        enabled: true,
        declaration: { schemaVersion: 1, agentPreset: 'good-preset' },
      },
    ]);
  });

  test('requires a package-root web client for panel applications', () => {
    const profileDir = createProfile();
    writePackage(profileDir, '@acme/subpath', {
      name: '@acme/subpath',
      dsh: { client: { platform: 'web' } },
      vythra: { workbench: { schemaVersion: 1, panelKey: 'vythra.app.subpath' } },
    });
    writePackage(profileDir, '@acme/root', {
      name: '@acme/root',
      exports: { './client': './client.js' },
      dsh: { client: { platform: 'web' } },
      vythra: { workbench: { schemaVersion: 1, panelKey: 'vythra.app.root' } },
    });

    const records = buildWorkbenchApplications({
      candidates: [candidate('@acme/subpath'), candidate('@acme/root')],
      profileDir,
    });
    expect(records.find(r => r.packageName === '@acme/subpath')?.issue)
      .toEqual({ code: 'client-entry-unsupported', field: 'client' });
    expect(records.find(r => r.packageName === '@acme/root')?.issue).toBeUndefined();
  });

  test('marks both sides of a shared panel key and leaves other applications usable', () => {
    const profileDir = createProfile();
    for (const name of ['@acme/a', '@acme/b', '@acme/c']) {
      writePackage(profileDir, name, {
        name,
        exports: { './client': './client.js' },
        dsh: { client: { platform: 'web' } },
        vythra: { workbench: { schemaVersion: 1, panelKey: name === '@acme/c' ? 'vythra.app.c' : 'vythra.app.shared' } },
      });
    }

    const records = buildWorkbenchApplications({
      candidates: [candidate('@acme/b'), candidate('@acme/c'), candidate('@acme/a')],
      profileDir,
    });
    expect(records.map(r => r.packageName)).toEqual(['@acme/a', '@acme/b', '@acme/c']);
    expect(records[0].issue).toEqual({ code: 'panel-key-conflict', field: 'panelKey' });
    expect(records[1].issue).toEqual({ code: 'panel-key-conflict', field: 'panelKey' });
    expect(records[2].issue).toBeUndefined();
  });

  test('marks both sides of a shared agent preset', () => {
    const profileDir = createProfile();
    for (const name of ['@acme/a', '@acme/b']) {
      writePackage(profileDir, name, {
        name,
        vythra: { workbench: { schemaVersion: 1, agentPreset: 'shared-preset' } },
      });
    }

    const records = buildWorkbenchApplications({
      candidates: [candidate('@acme/a'), candidate('@acme/b')],
      profileDir,
    });
    expect(records.every(r => r.issue?.code === 'agent-preset-conflict')).toBe(true);
  });

  test('carries the plugin load error through without reinterpreting it', () => {
    const profileDir = createProfile();
    writePackage(profileDir, '@acme/app', {
      name: '@acme/app',
      vythra: { workbench: { schemaVersion: 1, agentPreset: 'contract-review' } },
    });

    const [record] = buildWorkbenchApplications({
      candidates: [candidate('@acme/app', { pluginErrorCode: 'incompatible-version' })],
      profileDir,
    });
    expect(record.pluginErrorCode).toBe('incompatible-version');
  });
});
