import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { SqliteStore } from '../src/main/sqliteStore'
import { Providers } from '../src/main/providers'
import type { Session } from '../src/shared/cowork'

it('restores sessions in order and marks interrupted turns without replaying them', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'vy-sqlite-')), 'test.db')
  const db = new SqliteStore(file)
  const session: Session = {
    id: 's',
    model: 'a',
    providerId: 'p',
    workspace: '',
    version: 1,
    turns: [{ id: 't1', prompt: '1', text: 'A', phase: 'completed' }],
  }
  db.save(session)
  db.bind('s', 'native')
  session.turns.push({ id: 't2', prompt: '2', text: 'partial', phase: 'running' })
  session.version++
  db.save(session)
  db.close()
  const restored = new SqliteStore(file)
  const [saved] = restored.sessions()
  expect(saved.version).toBe(3)
  expect(saved.turns.map((t) => t.phase)).toEqual(['completed', 'failed'])
  expect(saved.turns[1].text).toContain('partial')
  expect(restored.binding('s')).toBe('native')
  restored.close()
})
it('manages providers and forbids forwarding saved secrets to edited origins', async () => {
  const db = new SqliteStore(':memory:')
  const models = new Providers(
    db,
    { seal: (key) => Buffer.from(key), open: (data) => data.toString() },
    () => true,
  )
  const run = (cmd: unknown) => models.manage(cmd, () => {})
  const value = {
    id: '',
    name: 'one',
    model: 'm',
    baseURL: 'https://example.org/v1',
    key: 'sample-secret',
  }
  const first = await run({ type: 'save', value })
  expect(JSON.stringify(first)).not.toContain(value.key)
  const update = { ...value, id: first.active, key: '', name: 'renamed' }
  await expect(
    run({ type: 'test', value: { ...update, baseURL: 'https://other.example.org' } }),
  ).rejects.toThrow('已绑定')
  await expect(
    run({ type: 'save', value: { ...value, baseURL: 'http://example.org' } }),
  ).rejects.toThrow()
  await run({ type: 'save', value: update })
  expect(models.route().key).toBe(value.key)
  const second = await run({ type: 'save', value: { ...value, model: 'second' } })
  expect(models.route().model).toBe('second')
  await run({ type: 'activate', id: first.active })
  expect(models.route().model).toBe('m')
  await run({ type: 'remove', id: second.active })
  expect(models.list().models).toHaveLength(1)
  db.close()
})
