import { build } from 'esbuild'

await build({
  entryPoints: ['src/main/main.ts', 'src/main/preload.ts'],
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  bundle: true,
  external: ['electron'],
  outdir: 'dist-electron',
  outExtension: { '.js': '.cjs' },
})
