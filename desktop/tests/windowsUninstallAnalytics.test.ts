import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

test('installer and uninstaller do not load or send legacy analytics', () => {
  expect(read('scripts/nsis-installer.nsh')).not.toMatch(/uninstall-analytics|UninstallAnalytics|rlogs\.youdao/i);
  expect(read('scripts/verify-installer-patches.cjs')).toContain('windowsUninstallAnalytics.test.ts');
});

test('desktop startup does not attach analytics transports or session-title uploads', () => {
  expect(read('src/main/main.ts')).not.toMatch(/startUninstallAnalytics|initializeRemoteTelemetry|new MainLogReporter|new UsageTitleSync|usage\/session-metadata/);
});
