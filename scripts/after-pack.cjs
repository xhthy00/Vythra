const { cpSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const { execFileSync } = require('node:child_process')

// electron-builder filters node_modules in extraResources. Copy the isolated
// runtime tree explicitly, preserving package exports and native add-ons.
module.exports = async ({ appOutDir, packager }) => {
  const project = packager.projectDir
  const dest = join(appOutDir, 'resources', 'dsh-runtime')
  const src = join(project, 'vendor', 'dsh-runtime', 'current', 'node_modules')
  if (!existsSync(join(src, '@deepseek-ai', 'dsh', 'lib', 'bin.js'))) throw Error('DSH is not installed')
  cpSync(src, join(dest, 'node_modules'), {
    recursive: true,
    filter: (file) => !file.endsWith(require('node:path').sep + '.bin'),
  })
  execFileSync(process.execPath, [join(project, 'scripts', 'check-dsh.mjs'), dest], { stdio: 'inherit' })
  const version = execFileSync(
    join(dest, 'node.exe'),
    [join(dest, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'), '--version'],
    { encoding: 'utf8', windowsHide: true },
  ).trim()
  if (version !== require('./dsh-runtime/package.json').dependencies['@deepseek-ai/dsh'])
    throw Error('Packaged DSH version mismatch')
}
