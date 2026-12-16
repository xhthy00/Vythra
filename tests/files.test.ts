import { it, expect, vi } from 'vitest'
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  mkdirSync,
  existsSync,
  renameSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Session } from '../src/shared/cowork'
import { ToolGate } from '../src/main/permissions/toolGate'
import { inspect } from '../src/main/permissions/files'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'vy-files-'))
  const s: Session = {
    id: 'session',
    workspace: root,
    version: 1,
    turns: [{ id: 'turn', text: '', prompt: 'test', write: true, phase: 'running' }],
  }
  const gate = new ToolGate(() => {}, 1000)
  const controller = new AbortController()
  const call = (path = 'docs/setup.md') =>
    gate.execute(
      s,
      { operation: 'write', callId: 'one', args: { path, content: 'next' } },
      controller.signal,
    )
  const id = () => s.turns[0].steps![0].id
  const approve = () => gate.decide(s.id, 'turn', id(), true)
  return { root, s, gate, controller, call, id, approve, target: join(root, 'docs/setup.md') }
}

it('enforces read-only, workspace boundaries and sensitive paths', async () => {
  const { root, s, call, target } = fixture()
  s.turns[0].write = false
  expect(await call()).toContain('只读')
  expect(existsSync(target)).toBe(false)
  for (const path of [
    '../test',
    'C:\\test',
    '/a',
    'a\\..\\a',
    'a:stream',
    'a//b',
    'CON.txt',
    '.env.local',
    '.git/config',
    'x.',
  ])
    expect(() => inspect(root, path)).toThrow()
})
it('requires a single bound approval and deduplicates callbacks', async () => {
  const { gate, id, call, target, approve } = fixture()
  const done = call()
  expect(existsSync(target)).toBe(false)
  expect(() => gate.decide('wrong', 'turn', id(), true)).toThrow()
  expect(() => gate.decide('session', 'wrong', id(), true)).toThrow()
  approve()
  expect(await done).toContain('已写入')
  expect(() => approve()).toThrow()
  expect(await call()).toContain('不重复')
  expect(readFileSync(target, 'utf8')).toBe('next')
})
it('rejects changed contents after review', async () => {
  const { root, call, target, approve } = fixture()
  mkdirSync(join(root, 'docs'))
  writeFileSync(target, 'old')
  const done = call()
  writeFileSync(target, 'changed')
  approve()
  expect(await done).toContain('变化')
  expect(readFileSync(target, 'utf8')).toBe('changed')
})
it('rejects junction replacement during review', async () => {
  const { root, call, approve } = fixture()
  const sub = join(root, 'docs'),
    other = mkdtempSync(join(tmpdir(), 'vy-outside-'))
  mkdirSync(sub)
  const done = call()
  renameSync(sub, join(root, 'moved'))
  symlinkSync(other, sub, 'junction')
  approve()
  expect(await done).toContain('链接')
  expect(existsSync(join(other, 'setup.md'))).toBe(false)
})
it('expires on abort or timeout', async () => {
  vi.useFakeTimers()
  try {
    for (const cancel of [true, false]) {
      const { controller, call, target, approve } = fixture()
      const done = call()
      if (cancel) controller.abort()
      else vi.advanceTimersByTime(1100)
      expect(await done).toContain('失效')
      expect(() => approve()).toThrow()
      expect(existsSync(target)).toBe(false)
    }
  } finally {
    vi.useRealTimers()
  }
})
