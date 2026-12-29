import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, test } from 'vitest';

import { hasPackageRootWebClient, readWorkbenchDeclaration } from '../src/shared/workbench/manifest';

const BUNDLE_DIR = path.resolve(__dirname, '..', 'dsh-bundles', 'vythra-audit-workpaper');
const read = (file: string): string => fs.readFileSync(path.join(BUNDLE_DIR, file), 'utf8');

describe.skipIf(!fs.existsSync(path.join(BUNDLE_DIR, 'package.json')))('vythra-audit-workpaper workbench plugin', () => {
  test('is a valid Vythra workbench panel plugin with a package-root web client and its runtime packages', () => {
    const manifest = JSON.parse(read('package.json')) as Record<string, any>;
    expect(readWorkbenchDeclaration(manifest)).toEqual({
      kind: 'valid',
      declaration: { schemaVersion: 1, panelKey: 'vythra.app.audit-workpaper' },
    });
    expect(hasPackageRootWebClient(manifest)).toBe(true);
    expect(manifest.name).toBe('@vythra/dsh-audit-workpaper');
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+/);
    // v0.5: Excel template engine needs exceljs + jszip at runtime; React stays
    // a build-time dependency supplied by the DSH host.
    expect(manifest.dependencies).toMatchObject({
      exceljs: expect.any(String),
      jszip: expect.any(String),
    });
    expect(manifest.devDependencies).toMatchObject({
      react: expect.any(String),
      'lucide-react': expect.any(String),
      esbuild: expect.any(String),
    });
    // The panel app is opened from the workbench catalog, not a second sidebar icon.
    expect(manifest.vythra?.workbench).toEqual({ schemaVersion: 1, panelKey: 'vythra.app.audit-workpaper' });
    // Frontend libraries remain build-time only.
    expect(manifest.dependencies ?? {}).not.toHaveProperty('react');
    expect(manifest.dependencies ?? {}).not.toHaveProperty('react-dom');
  });

  test('the client registers the declared panel key under its package module id with main-slot ownership', () => {
    const client = read('client.js');
    expect(client).toContain("id: '@vythra/dsh-audit-workpaper'");
    expect(client).toContain('vythra.app.audit-workpaper');
    expect(client).toMatch(/var PANEL_ID = "vythra\.app\.audit-workpaper"/);
    expect(client).toMatch(/name: "main"/);
    expect(client).toContain('key: PANEL_ID');
    // Must not register the legacy sidebar panel, so the workbench catalog is the only entry.
    expect(client).not.toContain('sidebar.panellist');
    // Client is compiled from the seven-module workbench (not a placeholder).
    expect(client).toContain('src/client/App.jsx');
    expect(client).toContain('NAV_GROUPS');
    expect(client).toContain('WorkpapersPage');
    expect(client).toContain('GenerationPage');
  });

  test('the client only requires the host React and never bundles its own ReactDOM copy', () => {
    const client = read('client.js');
    // DSH supplies the React runtime. The plugin must not bundle a second ReactDOM:
    // a foreign ReactDOM copy crashes on the host's React internals (ReactCurrentBatchConfig).
    expect(client).toMatch(/require\("react"\)/);
    expect(client).not.toMatch(/require\(["']react-dom/);
    expect(client).not.toContain('react-dom');
    expect(client).not.toContain('ReactDOM');
    expect(client).not.toContain('createPortal');
    // No imports of private DSH packages; only the public slot API is used.
    expect(client).not.toMatch(/require\(["']@deepseek-ai\//);
    expect(client).not.toMatch(/from\s+["']@deepseek-ai\//);
    // The DSH slot registration is the only integration surface used by this bundle.
    expect(client).toContain('ctx.slots.inject("main"');
    expect(client).toContain('ctx.slots.register({ name: "main", key: PANEL_ID }');
  });

  test('the Host patch mounts the package and registers the authenticated same-origin route', () => {
    expect(read('cordis.patch.yml')).toContain("name: '@vythra/dsh-audit-workpaper'");
    const host = read('index.js');
    expect(host).toContain("path: '/vythra-audit-workpaper'");
    expect(host).toContain("auth: 'required'");
    expect(host).toContain('process.env.DSH_HOME');
    expect(host).toContain("'vythra-audit-workpaper-local'");
    expect(host).toContain('resolveDataDir');
    expect(read('lib/lean-store.js')).toContain('workspace.json');
    expect(read('lib/http.js')).not.toContain('x-audit-actor');
    expect(read('lib/lean-service.js')).not.toContain('PermissionError');
    expect(read('lib/lean-service.js')).not.toContain('USERS');
    expect(fs.existsSync(path.join(BUNDLE_DIR, 'lib', 'data', 'standards.json'))).toBe(true);
    // v0.5 import → mapping → reconciliation → generated workpapers → template run
    for (const file of ['normalize.js', 'engine.js', 'workpapers.js', 'template-engine.js', 'source.js', 'journal.js', 'demo.js']) {
      expect(fs.existsSync(path.join(BUNDLE_DIR, 'lib', file))).toBe(true);
    }
    expect(fs.existsSync(path.join(BUNDLE_DIR, 'node_modules', 'exceljs', 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(BUNDLE_DIR, 'node_modules', 'jszip', 'package.json'))).toBe(true);
    // The template engine and demo files are shipped for generation and the
    // bundled regression samples live in samples/ (not required at runtime).
    expect(fs.existsSync(path.join(BUNDLE_DIR, 'samples', 'template-builtin.xlsx'))).toBe(true);
  });

  test('the plugin locale describes the workbench entry and ships its icon and implementation notes', () => {
    const zh = JSON.parse(read('locale/zh.json')) as { meta?: { title?: string; description?: string } };
    const en = JSON.parse(read('locale/en.json')) as { meta?: { title?: string; description?: string } };
    expect(zh.meta?.title).toBe('审计底稿工作台');
    expect(zh.meta?.description).toMatch(/底稿生成|底稿编制|本机优先/);
    expect(en.meta?.title).toMatch(/audit/i);
    expect(en.meta?.description).toBeTruthy();
    expect(fs.existsSync(path.join(BUNDLE_DIR, 'icon.svg'))).toBe(true);
    expect(fs.statSync(path.join(BUNDLE_DIR, 'icon.svg')).size).toBeLessThanOrEqual(256 * 1024);
    expect(fs.existsSync(path.join(BUNDLE_DIR, 'IMPLEMENTATION.md'))).toBe(true);
    expect(read('IMPLEMENTATION.md')).toMatch(/Vythra 应用工作台|应用工作台/);
  });
});
