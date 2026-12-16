import { copyFileSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import { baseline, checkLayout } from '../src/main/libs/dsh/runtimeLayout.ts'

const cwd = resolve('vendor/dsh-runtime/current')
mkdirSync(cwd, { recursive: true })
const lock = readFileSync('scripts/dsh-runtime/package-lock.json', 'utf8')
const unchanged =
  existsSync(join(cwd, 'package-lock.json')) &&
  readFileSync(join(cwd, 'package-lock.json'), 'utf8') === lock
for (const file of ['package.json', 'package-lock.json'])
  copyFileSync(join('scripts/dsh-runtime', file), join(cwd, file))
if (
  !unchanged ||
  !existsSync(join(cwd, 'node_modules/@deepseek-ai/dsh/lib/bin.js')) ||
  process.argv.includes('--force')
) {
  const result = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (result.status !== 0) throw Error('DSH npm ci failed')
}
copyFileSync('dsh-bundles/vythra-host/tools.mjs', join(cwd, 'vythra-tools.mjs'))
const node = join(cwd, process.platform === 'win32' ? 'node.exe' : 'node')
copyFileSync(process.execPath, node)
copyFileSync(join(dirname(process.execPath), 'LICENSE'), join(cwd, 'NODE-LICENSE'))
writeFileSync(
  join(cwd, 'runtime-build-info.json'),
  JSON.stringify({ ...baseline, node: process.version, platform: process.platform, arch: process.arch }),
)
const errors = checkLayout(cwd)
if (errors.length) throw Error(errors.join('\n'))
console.log('DSH prepared', baseline.version, process.version)
