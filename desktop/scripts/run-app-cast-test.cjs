// Run outside Electron so test cleanup never follows host bundle junctions.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
if (process.platform !== 'win32' || process.arch !== 'x64')
  throw new Error('Requires an interactive Windows x64 desktop');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vythra-app-cast-'));
try {
  const result = spawnSync(require('electron'), [path.join(__dirname, 'e2e-app-cast.cjs'), temp], {
    stdio: 'inherit',
    timeout: 85000,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
}
