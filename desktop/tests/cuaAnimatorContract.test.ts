import * as fs from 'node:fs';
import * as path from 'node:path';

import { describe, expect, test } from 'vitest';

const root = path.resolve(__dirname, '..');
const read = (relative: string): string => fs.readFileSync(path.join(root, relative), 'utf8');

describe('DSH native CUA animator runtime contract', () => {
  test('builds the animator from the pinned runtime source before packaging', () => {
    const script = read('scripts/build-dsh-runtime.cjs');
    expect(script).toContain('const BUILDER_VERSION = 5');
    expect(script).toContain('function buildCuaAnimator()');
    expect(script).toContain('const CUA_ANIMATIONS_PACKAGE_DIR');
    expect(script).toContain("path.join(CUA_ANIMATIONS_PACKAGE_DIR, 'native', 'build.mjs')");
    expect(script).toContain("'--arch', target.arch");
    expect(script.indexOf('buildCuaAnimator();')).toBeGreaterThan(script.indexOf('installArgs'));
    expect(script).toContain('function validateCuaAnimatorArtifacts()');
  });

  test('the upgrade gate requires the matching animator binary and receipt hash', () => {
    const script = read('scripts/dsh-upgrade-check.cjs');
    expect(script).toContain("'@deepseek-ai/dsh-cua-animations'");
    expect(script).toContain("'dsh-cua-animator.exe'");
    expect(script).toContain("'dsh-cua-animator.json'");
    expect(script).toContain('record?.sha256 !== actual');
    expect(script).toContain('animationsAvailable');
  });

  test('packaging unpacks the native animation payload outside app.asar', () => {
    const builder = JSON.parse(read('electron-builder.json')) as { asarUnpack: string[] };
    expect(builder.asarUnpack).toContain(
      'vendor/dsh-runtime/current/node_modules/@deepseek-ai/dsh-cua-animations/native/bin/**',
    );
    const hooks = read('scripts/electron-builder-hooks.cjs');
    expect(hooks).toContain('function verifyPackagedCuaAnimator');
    expect(hooks).toContain("verifyPackagedCuaAnimator(path.join(context.appOutDir, 'resources'), 'win32', 'x64')");
    expect(hooks).toContain("verifyPackagedCuaAnimator(resourcesDir, 'darwin', resolveTargetArch(context))");
  });
});
