import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGateway } from '../server.mjs'

const version = { bundle_id: 'edu', manifest_hash: 'a'.repeat(64) }
const source = {
  object: 'scores',
  grain: ['record'],
  dimensions: [
    { id: 'exam', label: 'Exam', description: '', fields: ['exam'], labels: ['exam'], parents: [], identity_scope: 'global' },
  ],
  measures: [
    { id: 'valid.avg', label: 'Mean', description: '', field: 'score', operation: 'avg', population: 'valid', required_dimensions: ['exam'] },
    { id: 'valid.count', label: 'Count', description: '', field: 'score', operation: 'count', population: 'valid', required_dimensions: ['exam'] },
  ],
  capabilities: [{ id: 'ranking', measures: ['valid.avg'], operations: ['rank'] }],
}

// Stand-in for the independent DataSemantic service behind the gateway.
async function upstream() {
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const path = new URL(req.url, 'http://service').pathname
    const send = value => res.end(JSON.stringify(value))
    if (path.endsWith('/semantic-catalog')) return send({ ...version, schema_version: 2, sources: [source] })
    if (path === '/internal/v1/plan') {
      return send({ ...version, request_id: 'plan-1', dialect: 'postgres', physical_sql: JSON.parse(raw).semantic_sql })
    }
    if (path === '/internal/v1/execute') {
      const distinct = JSON.parse(raw).physical_sql.includes('DISTINCT')
      const rows = distinct ? [['exam_demo', 'exam_demo']] : [[40, 2]]
      return send({
        request_id: 'exec-1', source_id: 'test', dialect: 'postgres', columns: distinct ? ['k0', 'k1'] : ['m0', 'm1'],
        rows, row_count: rows.length, truncated: false,
      })
    }
    res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}

test('gateway answers only the three tools, for live per-user grants, on the bound publication', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'semantic-gateway-'))
  const service = await upstream()
  t.after(() => service.close())
  const serviceToken = randomBytes(32).toString('hex')
  const userToken = randomBytes(32).toString('hex')
  const file = join(dir, 'service.json')
  writeFileSync(file, JSON.stringify({
    ...version, url: 'http://127.0.0.1:' + service.address().port, token: serviceToken,
    source_id: 'test', model: 'scores', policy: 'pilot',
  }))
  const grant = {
    sha256: createHash('sha256').update(userToken).digest('hex'), user: 'teacher-1', policy: 'pilot',
    expires: new Date(Date.now() + 120_000).toISOString(), file: 'service.json',
  }
  const policy = join(dir, 'grants.json')
  writeFileSync(policy, JSON.stringify({ grants: [grant] }))
  const gateway = createGateway(policy)
  gateway.listen(0, '127.0.0.1')
  await once(gateway, 'listening')
  t.after(() => gateway.close())
  const base = 'http://127.0.0.1:' + gateway.address().port
  const call = (tool, body, token = userToken) => fetch(base + '/api/v1/' + tool, {
    method: 'POST',
    headers: token ? { authorization: 'Bearer ' + token, 'content-type': 'application/json' } : { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
  const request = { session: randomUUID(), ...version, model: 'scores', policy: 'pilot' }
  assert.equal((await fetch(base + '/api/v1/datasets')).status, 401)
  const listing = await fetch(base + '/api/v1/datasets', { headers: { authorization: 'Bearer ' + userToken } })
  assert.deepEqual(await listing.json(), { datasets: [{ ...version, model: 'scores', policy: 'pilot' }] })

  assert.equal((await fetch(base + '/api/v1/discover')).status, 404)
  assert.equal((await call('execute', request)).status, 404)
  assert.equal((await call('discover', request, '')).status, 401)
  assert.equal((await call('discover', request, randomBytes(32).toString('hex'))).status, 403)
  assert.equal((await call('discover', request, serviceToken)).status, 403)
  assert.equal((await call('discover', { ...request, session: 'not-a-uuid' })).status, 400)
  assert.equal((await call('discover', { ...request, policy: 'other' })).status, 403)
  assert.equal((await call('discover', { ...request, manifest_hash: 'b'.repeat(64) })).status, 409)
  assert.equal((await call('query', { ...request, args: { measures: ['unknown'] } })).status, 422)
  assert.equal((await call('discover', JSON.stringify(request).padEnd(20_000, ' '))).status, 413)

  const discovered = await call('discover', request)
  assert.equal(discovered.status, 200)
  const catalog = await discovered.json()
  assert.equal(catalog.ok, true)
  assert.equal(catalog.result.catalog, 'v2')
  assert.deepEqual(catalog.result.measures.map(measure => measure.id), ['valid.avg', 'valid.count'])
  assert.ok(!JSON.stringify(catalog).includes(serviceToken))

  const resolved = await (await call('resolve', { ...request, args: { dimension: 'exam', text: 'demo' } })).json()
  assert.equal(resolved.result.candidates.length, 1)
  const ref = resolved.result.candidates[0].ref
  const queried = await (await call('query', {
    ...request, args: { measures: ['valid.avg', 'valid.count'], filters: [ref] },
  })).json()
  assert.deepEqual(queried.result.rows, [[40, 2]])
  assert.equal(queried.result.executionId, 'exec-1')

  // A reference belongs to one gateway session and never works in another.
  const other = await call('query', {
    ...request, session: randomUUID(), args: { measures: ['valid.avg', 'valid.count'], filters: [ref] },
  })
  assert.equal(other.status, 422)
  assert.equal((await call('discover', { ...request, args: { source: 'foreign' } })).status, 422)
  const config = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...config, scope: 'bundle', model: version.bundle_id }))
  const whole = { ...request, model: version.bundle_id }
  const directory = await (await call('discover', whole)).json()
  assert.equal(directory.result.sources[0].source, 'scores')
  const detail = await (await call('discover', { ...whole, args: { source: 'scores' } })).json()
  assert.equal(detail.result.model, 'scores')

  writeFileSync(policy, JSON.stringify({ grants: [{ ...grant, expires: new Date(Date.now() - 1000).toISOString() }] }))
  assert.equal((await call('discover', request)).status, 403)
})

test('gateway reports an unreachable service as unavailable, not as a rejected query', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'semantic-gateway-'))
  const token = randomBytes(32).toString('hex')
  writeFileSync(join(dir, 'service.json'), JSON.stringify({
    ...version, url: 'http://127.0.0.1:1', token: randomBytes(32).toString('hex'), model: 'scores', policy: 'pilot',
  }))
  const policy = join(dir, 'grants.json')
  writeFileSync(policy, JSON.stringify({ grants: [{
    sha256: createHash('sha256').update(token).digest('hex'), user: 'u', policy: 'pilot',
    expires: new Date(Date.now() + 120_000).toISOString(), file: 'service.json',
  }] }))
  const gateway = createGateway(policy)
  gateway.listen(0, '127.0.0.1')
  await once(gateway, 'listening')
  t.after(() => gateway.close())
  const response = await fetch('http://127.0.0.1:' + gateway.address().port + '/api/v1/discover', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ session: randomUUID(), ...version, model: 'scores', policy: 'pilot' }),
  })
  assert.equal(response.status, 503)
})
