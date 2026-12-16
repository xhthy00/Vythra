import { it, expect } from 'vitest'
import { checkLayout } from '../src/main/libs/dsh/runtimeLayout'
it('reports missing DSH artifacts in the app directory', () => {
  const problems = checkLayout(process.cwd())
  expect(problems).toContain('Missing: node_modules/@deepseek-ai/dsh/lib/bin.js')
  expect(problems).toContain('Missing: node_modules/@deepseek-ai/dsh/package.json')
})
