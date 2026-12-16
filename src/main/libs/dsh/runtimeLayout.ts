import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const baseline = { name: '@deepseek-ai/dsh', version: '0.2.2-rc.5' }

// Presence and version checks only. Never execute a discovered runtime here.
export function checkLayout(root: string) {
  const required = [
    'package.json',
    'node_modules/@deepseek-ai/dsh/package.json',
    'node_modules/@deepseek-ai/dsh/lib/bin.js',
    process.platform === 'win32' ? 'node.exe' : 'node',
    'runtime-build-info.json',
    'vythra-tools.mjs',
    'node_modules/@deepseek-ai/dsh-base',
    'node_modules/@deepseek-ai/dsh-web-app',
    'node_modules/@deepseek-ai/dsh-web-frontend/dist/index.html',
  ]
  const problems = required
    .filter((path) => !existsSync(join(root, path)))
    .map((path) => 'Missing: ' + path)
  function checkPackage(path: string, name: string, version: string) {
    const file = join(root, path)
    if (!existsSync(file)) return
    try {
      const pkg = JSON.parse(readFileSync(file, 'utf8'))
      if (pkg.name !== name || pkg.version !== version)
        problems.push(path + ' expected ' + name + '@' + version)
    } catch {
      problems.push('Invalid manifest: ' + path)
    }
  }
  checkPackage('node_modules/@deepseek-ai/dsh/package.json', baseline.name, baseline.version)
  const info = join(root, 'runtime-build-info.json')
  if (existsSync(info)) {
    try {
      const build = JSON.parse(readFileSync(info, 'utf8'))
      if (
        build.arch !== process.arch ||
        build.platform !== process.platform ||
        build.version !== baseline.version ||
        !/^v24\./.test(build.node)
      )
        problems.push('Runtime build target or version mismatch')
    } catch {
      problems.push('Invalid runtime build metadata')
    }
  }
  return problems
}
