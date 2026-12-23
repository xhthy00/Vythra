import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, test } from 'vitest';

import { DSH_WORKBENCH_BUNDLE_NAME } from '../src/shared/dshEngine/hostConstants';

const BUNDLE_DIR = path.resolve(__dirname, '..', 'dsh-bundles', 'vythra-workbench-embed');

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(BUNDLE_DIR, file), 'utf8')) as Record<string, unknown>;
}

describe('vythra-workbench-embed bundle', () => {
  test('declares the managed package name and a resolvable browser entry', () => {
    const manifest = readJson('package.json');

    expect(manifest.name).toBe(DSH_WORKBENCH_BUNDLE_NAME);
    expect(manifest.type).toBe('module');

    const exportsField = manifest.exports as Record<string, unknown>;
    expect(exportsField['.']).toBe('./host.mjs');
    expect(exportsField['./client']).toBe('./client.js');
    expect(fs.existsSync(path.join(BUNDLE_DIR, 'host.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(BUNDLE_DIR, 'client.js'))).toBe(true);
  });

  test('declares both a bundle patch and a web client so DSH can serve it', () => {
    const manifest = readJson('package.json');
    const dsh = manifest.dsh as { bundle?: { patch?: string }; client?: { platform?: string; inject?: string[] } };

    expect(dsh.bundle?.patch).toBe('./cordis.patch.yml');
    expect(fs.existsSync(path.join(BUNDLE_DIR, 'cordis.patch.yml'))).toBe(true);
    expect(dsh.client?.platform).toBe('web');
    expect(dsh.client?.inject).toContain('@deepseek-ai/dsh-client-ui-layout');
    expect(dsh.client?.inject).toContain('@deepseek-ai/dsh-client-ui-renderer');
  });

  test('inserts exactly one host anchor row', () => {
    const patch = fs.readFileSync(path.join(BUNDLE_DIR, 'cordis.patch.yml'), 'utf8');
    expect(patch).toContain('- insert:');
    expect(patch).toContain("name: './host.mjs'");
    expect(patch.match(/name: '\.\/host\.mjs'/g)).toHaveLength(1);
  });

  test('the host anchor registers no side effects', () => {
    const host = fs.readFileSync(path.join(BUNDLE_DIR, 'host.mjs'), 'utf8');
    expect(host).toContain('export function apply()');
    // A host anchor that did anything would change the DSH plugin graph.
    expect(host).not.toMatch(/ctx\./);
  });

  test('the client activates only behind the workbench hash flag', () => {
    const client = fs.readFileSync(path.join(BUNDLE_DIR, 'client.js'), 'utf8');
    expect(client).toContain("const HASH_FLAG = 'vythra-workbench'");
    expect(client).toContain("if (flag !== '1' && flag !== 'true') return null;");
    expect(client).toContain("if (!target) return;");
    // The legacy embed mode must stay untouched.
    expect(client).not.toContain('lobster-embed');
  });
});
