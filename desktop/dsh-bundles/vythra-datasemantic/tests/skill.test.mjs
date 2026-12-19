import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { SEMANTIC_SKILL_NAME, semanticQuestion } from '../lib/semantic-skill.mjs'

const user = text => ({ source: { kind: 'user' }, content: [{ type: 'text', text }] })
const raw = readFileSync(new URL('../../../SKILLs/semantic/SKILL.md', import.meta.url), 'utf8')
const parsed = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw)

test('bundles an enabled, user-invocable-only semantic skill with the query workflow', () => {
  assert.equal(SEMANTIC_SKILL_NAME, 'semantic')
  assert.ok(parsed)
  assert.match(parsed[1], /^name:\s*semantic$/m)
  assert.match(parsed[1], /^disable-model-invocation:\s*true$/m)
  assert.match(parsed[1], /^user-invocable:\s*true$/m)
  for (const term of ['semantic_discover', 'semantic_resolve', 'semantic_query', 'planned_only', 'truncated']) {
    assert.match(parsed[2], new RegExp(term))
  }
  const config = JSON.parse(readFileSync(new URL('../../../SKILLs/skills.config.json', import.meta.url), 'utf8'))
  assert.equal(config.defaults.semantic.enabled, true)
  assert.equal(config.defaults.semantic.alwaysEnabled, true)
})

test('removes the gesture from the question used for retrieval', () => {
  assert.equal(semanticQuestion([{ source: { kind: 'runtime-context' }, content: '/semantic' }]), '')
  assert.equal(semanticQuestion([user('/semantic-query /semantic/foo')]), '/semantic-query /semantic/foo')
  assert.equal(semanticQuestion([user('/semantic 各学校数学平均分')]), '各学校数学平均分')
  assert.equal(semanticQuestion([user('请 /semantic 查询考试批次')]), '请  查询考试批次')
  assert.equal(semanticQuestion([user('/semantic'), user('知识点掌握率')]), '知识点掌握率')
  assert.equal(semanticQuestion([user('普通问题，不带手势')]), '普通问题，不带手势')
})
