// Stages a self-contained copy of the gateway (server + query host module) and
// packs it with tar into <repo>/release. Run: node desktop/semantic-gateway/pack.mjs
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'))
const stage = mkdtempSync(join(tmpdir(), 'semantic-gateway-'))
const root = join(stage, 'package')
const out = resolve(here, '../../release', `vythra-semantic-gateway-${pkg.version}.tgz`)
try {
  mkdirSync(root)
  cpSync(join(here, 'server.mjs'), join(root, 'server.mjs'))
  cpSync(resolve(here, '../src/main/libs/dsh/dataSemantic.ts'), join(root, 'dataSemantic.ts'))
  cpSync(join(here, 'README.md'), join(root, 'README.md'))
  cpSync(join(here, 'grants.example.json'), join(root, 'grants.example.json'))
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: pkg.name, version: pkg.version, private: true, type: 'module', description: pkg.description,
    engines: pkg.engines, scripts: { start: 'node server.mjs' },
  }, null, 2) + '\n')
  const source = "'../src/main/libs/dsh/dataSemantic.ts'"
  const server = readFileSync(join(root, 'server.mjs'), 'utf8')
  if (!server.includes(source)) throw new Error('server.mjs no longer imports the expected host module')
  writeFileSync(join(root, 'server.mjs'), server.replace(source, "'./dataSemantic.ts'"))
  mkdirSync(dirname(out), { recursive: true })
  execFileSync('tar', ['-czf', out, '-C', stage, 'package'], { stdio: 'inherit' })
  console.log(out)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
