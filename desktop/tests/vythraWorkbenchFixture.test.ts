import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, test } from 'vitest';

import { hasPackageRootWebClient, readWorkbenchDeclaration } from '../src/shared/workbench/manifest';

const FIXTURE_DIR = path.resolve(
  __dirname,
  '..',
  'dsh-bundles',
  'fixtures',
  'vythra-workbench-fixture',
);

function read(file: string): string {
  return fs.readFileSync(path.join(FIXTURE_DIR, file), 'utf8');
}

const manifest = JSON.parse(read('package.json')) as Record<string, unknown>;
const patch = read('cordis.patch.yml');
const client = read('client.js');
const host = read('host.mjs');

describe('vythra-workbench-fixture', () => {
  test('passes the shared workbench declaration validator', () => {
    expect(readWorkbenchDeclaration(manifest)).toEqual({
      kind: 'valid',
      declaration: { schemaVersion: 1, panelKey: 'vythra.app.fixture', agentPreset: 'workbench-fixture' },
    });
    expect(hasPackageRootWebClient(manifest)).toBe(true);
  });

  test('the declared panel key is the key the client registers', () => {
    expect(manifest.name).toBe('@vythra/workbench-fixture');
    expect(client).toContain("const PANEL_KEY = 'vythra.app.fixture'");
    expect(client).toContain("name: 'main'");
    expect(client).toContain('key: PANEL_KEY');
    // The embed client proves ownership through the slot entry's module name,
    // which is the browser module id: the package name.
    expect(client).toContain("id: '@vythra/workbench-fixture'");
  });

  test('the declared agent preset is the preset the patch inserts', () => {
    expect(patch).toContain("name: '@deepseek-ai/dsh-agent-preset'");
    expect(patch).toContain('id: workbench-fixture');
  });

  test('the patch mounts a side-effect-free host anchor for client discovery', () => {
    expect(patch).toContain("name: './host.mjs'");
    expect(host).toContain('export function apply()');
    expect(host).not.toMatch(/ctx\./);
    expect(fs.existsSync(path.join(FIXTURE_DIR, 'host.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(FIXTURE_DIR, 'client.js'))).toBe(true);
  });

  test('the client renders without importing DSH packages', () => {
    // Only the module table's `react` is required; no build step, no bundler.
    expect(client).toContain("require('react')");
    expect(client).not.toContain("from '@deepseek-ai/");
  });
});
