import { resolve } from 'node:path'
import { baseline, checkLayout } from '../src/main/libs/dsh/runtimeLayout.ts'

const root = resolve(process.argv[2] ?? 'vendor/dsh-runtime/current')
const problems = checkLayout(root)
console.log({ root, baseline, problems })
if (problems.length) process.exitCode = 1
