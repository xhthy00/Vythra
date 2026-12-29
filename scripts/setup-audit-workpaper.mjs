import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const bundle = new URL('../desktop/dsh-bundles/vythra-audit-workpaper/', import.meta.url);
if (!existsSync(new URL('package.json', bundle))) {
  console.log('Optional audit workpaper bundle is absent.');
} else {
  const result = spawnSync(process.execPath, [
    process.env.npm_execpath, 'ci', '--omit=dev', '--prefer-offline', '--no-audit', '--no-fund', '--ignore-scripts',
  ], { cwd: fileURLToPath(bundle), stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
