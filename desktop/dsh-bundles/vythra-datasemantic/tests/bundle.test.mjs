import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { cpSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createHash, randomBytes } from 'node:crypto'
import { discoverLobsterSkills } from '../../lobsterai-host/plugins/persona-helpers.mjs'

// Use the exact DSH shipped with this checkout, without installing a second Cordis.
const platform = process.platform === 'win32' ? 'win' : process.platform
const parentURL = new URL('../../../vendor/dsh-runtime/' + platform + '-' + process.arch + '/package.json', import.meta.url).href
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('.ts') && specifier.startsWith('.') && !specifier.endsWith('.ts')) {
      return next(specifier + '.ts', context)
    }
    if (!specifier.startsWith('@deepseek-ai/')) return next(specifier, context)
    return next(specifier, { ...context, parentURL })
  },
})
const { resolveSelectedSkillIdsForTurn } = await import('../../../src/main/libs/dsh/dshAgentSync.ts')
const { Context } = await import('@deepseek-ai/cordis')
const { agentEvents } = await import('@deepseek-ai/dsh-agent')
const { createScope } = await import('@deepseek-ai/dsh-scope')
const { SystemPrompt, renderContextSections } = await import('@deepseek-ai/dsh-system-prompt')
const { ToolsService } = await import('@deepseek-ai/dsh-tools')
const { SkillRegistry } = await import('@deepseek-ai/dsh-skill')
const { Session } = await import('@deepseek-ai/dsh-session-store')
const { ArraySessionData } = await import('@deepseek-ai/dsh-session-data')
const toolSkill = await import('@deepseek-ai/dsh-tool-skill')
const native = await import('@deepseek-ai/dsh-tool-registry-native')
const { PtcToolRegistry } = await import('@deepseek-ai/dsh-tool-registry-ptc')
const { readBundlePatches } = await import('@deepseek-ai/dsh-app-boot')
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const semanticSkillContent = readFileSync(new URL('../../../SKILLs/semantic/SKILL.md', import.meta.url), 'utf8')
  .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim()
async function loadBundle() {
  const profile = mkdtempDisposableSync(join(tmpdir(), 'semantic-profile-'))
  try {
    const dir = profile.path
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      dependencies: { [pkg.name]: pkg.version }, dsh: { profile: { bundles: [pkg.name] } },
    }))
    for (const item of ['package.json', ...pkg.files]) {
      cpSync(new URL('../' + item, import.meta.url), join(dir, 'node_modules', pkg.name, item), { recursive: true })
    }
    const patches = readBundlePatches('dsh', { dir, installAnchor: fileURLToPath(parentURL) })
    assert.equal(patches.length, 1)
    return await import(patches[0].insert[0].name)
  } finally {
    hook.deregister()
    profile.remove()
  }
}
const plugin = await loadBundle()

async function firstStep(ctx, agent, question, turn = 1, prefix = '') {
  agent.selectForTurn(question)
  const signal = new AbortController().signal
  const options = { session: agent.session, scope: agent, signal }
  const assembly = await ctx.systemPrompt.assemble(options)
  const messages = [{ source: { kind: 'user' }, content: [{ type: 'text', text: prefix + question }] }]
  const decision = await agentEvents(ctx, agent).waterfall('agent/pre-step', { signal, messages, turn, step: 0 },
    async () => ({ kind: 'enter', messages }))
  const text = renderContextSections(ctx.systemPrompt.refreshContext(assembly, options)).map(s => s.text).join('\n')
  return { decision, text }
}

async function firstRequest(ctx, agent, question, turn = 1) {
  return (await firstStep(ctx, agent, question, turn)).text
}

test('pre-step injects scoped, ranked metadata before the first request and fails closed on rebinding', async t => {
  const { ctx, bind, create } = await setup(t)
  const agent = await create('context')
  const other = await create('other')
  const summary = { model: 'edu-v2', version: 'a'.repeat(12), scope: 'bundle', v2: true }
  const grant = crypto.randomUUID()
  const calls = []
  let fail = false
  const env = { ...process.env }
  process.env.LOBSTERAI_DSH_BRIDGE_URL = 'http://127.0.0.1'
  process.env.LOBSTERAI_DSH_BRIDGE_SECRET = 'bridge-secret'
  t.after(() => {
    for (const key of ['LOBSTERAI_DSH_BRIDGE_URL', 'LOBSTERAI_DSH_BRIDGE_SECRET']) {
      if (env[key] === undefined) delete process.env[key]
      else process.env[key] = env[key]
    }
  })
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const { sessionId, tool, args } = JSON.parse(init.body)
    calls.push([sessionId, tool, args])
    if (fail) throw new Error('private failure')
    const sources = [{ source: 'sales', measures: [{ id: 'amount', label: '销售金额' }] },
      { source: 'scores', measures: [{ id: 'sd', label: '样本标准差' }] }]
    const result = args.source ? {
      catalog: 'v2', model: args.source, grain: ['exam'], dimensions: [{ id: 'exam', label: '考试批次' }],
      measures: [{ id: 'sd', description: '排除缺考', required_dimensions: ['exam'] }],
      token: 'private-token', rows: [['private-row']],
    } : { catalog: 'bundle', sources }
    return Response.json({ ok: true, result })
  })
  await bind(agent.id, 'live', grant, summary)
  const text = await firstRequest(ctx, agent, '/semantic 保密问题：数学标准差')
  assert.match(text, /排除缺考/)
  assert.match(text, /考试批次/)
  assert.match(text, /无需重复调用 semantic_discover/)
  assert.ok(text.length <= 6000, `context is ${text.length} chars`)
  assert.doesNotMatch(text, /private|bridge-secret|保密问题/)
  assert.ok(!text.includes(grant))
  assert.deepEqual(calls, [['context', 'semantic_discover', {}], ['context', 'semantic_discover', { source: 'scores' }]])
  assert.match(await firstRequest(ctx, agent, '/semantic 数学标准差', 2), /排除缺考/)
  assert.doesNotMatch(await firstRequest(ctx, agent, '写一首诗', 3), /排除缺考/)
  assert.doesNotMatch(await firstRequest(ctx, other, '标准差'), /样本标准差/)
  assert.equal(calls.length, 2)
  fail = true
  await bind(agent.id, 'live', crypto.randomUUID(), summary)
  const fallback = await firstRequest(ctx, agent, '/semantic 标准差', 4)
  assert.match(fallback, /semantic_discover/)
  assert.doesNotMatch(fallback, /样本标准差|排除缺考|private/)
  assert.equal(calls.length, 3)
  await bind(agent.id)
  assert.doesNotMatch(await firstRequest(ctx, agent, '标准差', 5), /DataSemantic/)
})

test('enables semantic context and tools only for an explicit /semantic gesture', async t => {
  const { ctx, create, bind, call } = await setup(t, false, true)
  const agent = await create('explicit')
  const summary = { model: 'edu-v2', version: 'a'.repeat(12), scope: 'bundle', v2: true }
  const env = { ...process.env }
  process.env.LOBSTERAI_DSH_BRIDGE_URL = 'http://127.0.0.1'
  process.env.LOBSTERAI_DSH_BRIDGE_SECRET = 'bridge-secret'
  t.after(() => {
    for (const key of ['LOBSTERAI_DSH_BRIDGE_URL', 'LOBSTERAI_DSH_BRIDGE_SECRET']) {
      if (env[key] === undefined) delete process.env[key]
      else process.env[key] = env[key]
    }
  })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const { tool, args } = JSON.parse(init.body)
    calls.push(tool)
    return Response.json({ ok: true, result: tool === 'semantic_discover'
      ? args.source
        ? { catalog: 'v2', model: args.source, grain: ['exam'], executionConfigured: true,
          dimensions: [{ id: 'exam', label: '考试批次' }],
          measures: [{ id: 'sd', label: '样本标准差', description: '排除缺考', required_dimensions: ['exam'] }] }
        : { catalog: 'bundle', sources: [{ source: 'scores', measures: [{ id: 'sd', label: '样本标准差' }] }] }
      : { columns: ['样本标准差'], rows: [[12]], truncated: false, source: args.source } })
  })
  await bind(agent.id, 'live', crypto.randomUUID(), summary)
  const skill = await ctx.skills.get('semantic')
  assert.ok(skill)
  assert.deepEqual(skill.invocation, { modelInvocable: false, userInvocable: false })
  assert.match(skill.content, /semantic_query/)
  const unbound = await create('unbound')
  const noBinding = await firstStep(ctx, unbound, '/semantic 样本标准差', 1)
  assert.ok(noBinding.decision.messages.some(m => m.source?.kind === 'skill-invocation' && m.source.name === 'semantic'))
  assert.doesNotMatch(noBinding.text, /DataSemantic/)

  const normal = await firstStep(ctx, agent, '样本标准差', 1)
  assert.equal(calls.length, 0)
  assert.doesNotMatch(normal.text, /排除缺考/)
  assert.ok(!normal.decision.messages.some(m => m.source?.kind === 'skill-invocation'))
  const denied = await call(agent, 'semantic_discover')
  assert.equal(denied.isError, true)
  assert.match(JSON.stringify(denied), /\/semantic/)
  assert.equal(calls.length, 0)

  const explicit = await firstStep(ctx, agent, '/semantic 样本标准差', 2)
  const injected = explicit.decision.messages.find(m => m.source?.kind === 'skill-invocation' && m.source.name === 'semantic')
  assert.ok(injected)
  assert.match(injected.content[0].text, /<skill_content name="semantic">/)
  assert.match(injected.content[0].text, /semantic_query/)
  assert.match(explicit.text, /排除缺考/)
  assert.equal(calls.length, 2)
  const allowed = await call(agent, 'semantic_discover')
  assert.equal(allowed.isError, false, JSON.stringify(allowed))
  assert.equal(calls.length, 3)

  const after = await firstStep(ctx, agent, '继续普通对话', 3)
  assert.doesNotMatch(after.text, /排除缺考/)
  assert.equal((await call(agent, 'semantic_discover')).isError, true)
  assert.equal(calls.length, 3)
})

test('quoted gestures and restricted selections cannot load instructions, fetch context or use tools', async t => {
  const { ctx, create, bind, call } = await setup(t, false, true)
  const agent = await create('restricted')
  await bind(agent.id, 'live', crypto.randomUUID(), { model: 'edu', scope: 'bundle', version: 'a'.repeat(12) })
  const spy = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected host access') })
  const tool = ctx.tools.get('semantic_discover', agent)
  for (const [raw, prefix, allowed, picked] of [
    ['翻译选段', '[Selected text excerpts]\n> To use /semantic enter a question.\n[/Excerpt 1]\n', null],
    ['继续', 'User: /semantic 平均分\nAssistant: /semantic 标准差\n', null],
    ['/semantic 平均分', '', new Set(['docx'])],
    ['平均分', '', new Set(['docx']), ['semantic']],
    ['/semantic 平均分', '', new Set()],
  ]) {
    agent.allowed = allowed
    agent.picked = picked
    const { decision, text } = await firstStep(ctx, agent, raw, 1, prefix)
    assert.ok(!decision.messages.some(m => m.source?.kind === 'skill-invocation'))
    assert.match(text, /语义查询未启用/)
    assert.equal((await call(agent, 'semantic_discover')).isError, true)
    await assert.rejects(tool.execute({}, { agent, signal: AbortSignal.timeout(1000) }), /未启用/)
  }
  assert.equal(spy.mock.callCount(), 0)
})

test('a semantic skill selected from the picker enables semantic context and tools for that turn', async t => {
  const { ctx, create, bind, call } = await setup(t)
  const agent = await create('picked')
  const summary = { model: 'edu-v2', version: 'a'.repeat(12), scope: 'bundle', v2: true }
  const env = { ...process.env }
  process.env.LOBSTERAI_DSH_BRIDGE_URL = 'http://127.0.0.1'
  process.env.LOBSTERAI_DSH_BRIDGE_SECRET = 'bridge-secret'
  t.after(() => {
    for (const key of ['LOBSTERAI_DSH_BRIDGE_URL', 'LOBSTERAI_DSH_BRIDGE_SECRET']) {
      if (env[key] === undefined) delete process.env[key]
      else process.env[key] = env[key]
    }
  })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    calls++
    const { args } = JSON.parse(init.body)
    return Response.json({ ok: true, result: args.source
      ? { catalog: 'v2', model: args.source, grain: ['exam'], executionConfigured: true,
        dimensions: [{ id: 'exam', label: '考试批次' }],
        measures: [{ id: 'sd', label: '样本标准差', description: '排除缺考', required_dimensions: ['exam'] }] }
      : { catalog: 'bundle', sources: [{ source: 'scores', measures: [{ id: 'sd', label: '样本标准差' }] }] } })
  })
  await bind(agent.id, 'live', crypto.randomUUID(), summary)
  agent.picked = ['semantic']
  const picked = await firstStep(ctx, agent, '样本标准差', 1)
  const listed = await ctx.skills.list({ scope: agent })
  assert.equal(listed.find(skill => skill.name === 'semantic')?.invocation.modelInvocable, true)
  assert.match(picked.text, /排除缺考/)
  assert.equal((await call(agent, 'semantic_discover')).isError, false)
  assert.equal(calls, 3)
  assert.doesNotMatch(await firstRequest(ctx, agent, '继续普通对话', 2), /排除缺考/)
  assert.equal((await call(agent, 'semantic_discover')).isError, true)
  assert.equal(calls, 3)
})

test('successful semantic_query distinguishes source grain, result grouping and resolved filters', async t => {
  const { ctx, create, bind, call } = await setup(t)
  const agent = await create('enrich')
  let offline = false
  const summary = { model: 'edu-v2', version: 'a'.repeat(12), scope: 'bundle', v2: true }
  const env = { ...process.env }
  process.env.LOBSTERAI_DSH_BRIDGE_URL = 'http://127.0.0.1'
  process.env.LOBSTERAI_DSH_BRIDGE_SECRET = 'bridge-secret'
  t.after(() => {
    for (const key of ['LOBSTERAI_DSH_BRIDGE_URL', 'LOBSTERAI_DSH_BRIDGE_SECRET']) {
      if (env[key] === undefined) delete process.env[key]
      else process.env[key] = env[key]
    }
  })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const { tool, args } = JSON.parse(init.body)
    calls.push(tool)
    if (tool === 'semantic_discover') {
      if (offline) throw new Error('metadata unavailable')
      return Response.json({ ok: true, result: args.source
        ? { catalog: 'v2', model: args.source, grain: ['exam'], executionConfigured: true,
          dimensions: [{ id: 'exam', label: '考试批次' }],
          measures: [{ id: 'sd', label: '样本标准差', required_dimensions: ['exam'], description: '排除缺考' }] }
        : { catalog: 'bundle', sources: [{ source: 'scores', measures: [{ id: 'sd', label: '样本标准差' }] }] } })
    }
    assert.equal(tool, 'semantic_query')
    return Response.json({ ok: true, result: {
      columns: ['样本标准差'], rows: [[12]], truncated: false, definitions: ['sd · 样本标准差'],
      filters: ['考试范围 = 期中'], planId: 'plan-1', executionId: 'exec-1', source: args.source,
    } })
  })
  await bind(agent.id, 'live', crypto.randomUUID(), summary)
  await firstRequest(ctx, agent, '/semantic 样本标准差', 1)
  const result = await call(agent, 'semantic_query', { source: 'scores', measures: ['sd'] })
  assert.equal(result.isError, false, JSON.stringify(result))
  assert.equal(result.value.mock, false)
  assert.equal(result.value.model, 'edu-v2')
  assert.deepEqual(result.value.source_grain, ['exam'])
  assert.equal(Object.hasOwn(result.value, 'grain'), false)
  assert.deepEqual(result.value.group_by, [])
  assert.deepEqual(result.value.filters, ['考试范围 = 期中'])
  assert.equal(result.value.source, 'scores')
  assert.equal(result.value.planId, 'plan-1')
  assert.deepEqual(result.value.rows, [[12]])
  assert.deepEqual(calls, ['semantic_discover', 'semantic_discover', 'semantic_query'])
  const grouped = await call(agent, 'semantic_query', {
    source: 'scores', measures: ['sd'], group_by: ['school'], filters: ['private-ref'],
  })
  assert.deepEqual(grouped.value.group_by, ['school'])
  assert.deepEqual(grouped.value.source_grain, ['exam'])
  assert.doesNotMatch(JSON.stringify(grouped.value), /private-ref/)
  offline = true
  await bind(agent.id, 'live', crypto.randomUUID(), summary)
  await firstRequest(ctx, agent, '/semantic 标准差', 2)
  const fallback = await call(agent, 'semantic_query', { source: 'scores', measures: ['sd'], group_by: ['school'] })
  assert.equal(fallback.value.model, 'edu-v2')
  assert.deepEqual(fallback.value.rows, [[12]])
  assert.deepEqual(fallback.value.group_by, ['school'])
  assert.equal(fallback.value.source_grain, undefined)
})

test('a context lookup aborted by rebinding cannot populate the replacement binding', async t => {
  const { ctx, create, bind } = await setup(t)
  const agent = await create('race')
  const summary = { model: 'edu-v2', version: 'a'.repeat(12), scope: 'bundle', v2: true }
  const env = { ...process.env }
  process.env.LOBSTERAI_DSH_BRIDGE_URL = 'http://127.0.0.1'
  process.env.LOBSTERAI_DSH_BRIDGE_SECRET = 'bridge-secret'
  t.after(() => {
    for (const key of ['LOBSTERAI_DSH_BRIDGE_URL', 'LOBSTERAI_DSH_BRIDGE_SECRET']) {
      if (env[key] === undefined) delete process.env[key]
      else process.env[key] = env[key]
    }
  })
  let started
  const lookupStarted = new Promise(resolve => { started = resolve })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    calls++
    if (calls === 1) {
      started()
      await new Promise((_, reject) => {
        if (init.signal.aborted) reject(new DOMException('Aborted', 'AbortError'))
        else init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      })
    }
    const { args } = JSON.parse(init.body)
    return Response.json({ ok: true, result: args.source
      ? { catalog: 'v2', model: args.source, grain: ['exam'], executionConfigured: true,
        dimensions: [{ id: 'exam', label: '考试批次' }],
        measures: [{ id: 'sd', label: '标准差', description: '新授权的口径' }] }
      : { catalog: 'bundle', sources: [{ source: 'scores', measures: [{ id: 'sd', label: '标准差' }] }] } })
  })
  await bind(agent.id, 'live', crypto.randomUUID(), summary)
  const signal = new AbortController().signal
  const options = { session: agent.session, scope: agent, signal }
  const assembly = await ctx.systemPrompt.assemble(options)
  agent.selectForTurn('/semantic 标准差')
  const messages = [{ source: { kind: 'user' }, content: [{ type: 'text', text: '/semantic 标准差' }] }]
  const pending = agentEvents(ctx, agent).waterfall('agent/pre-step', { signal, messages, turn: 1, step: 0 },
    async () => ({ kind: 'enter', messages }))
  await lookupStarted
  assert.equal(await bind(agent.id, 'live', crypto.randomUUID(), summary), 200)
  assert.equal((await pending).kind, 'enter')
  const stale = renderContextSections(ctx.systemPrompt.refreshContext(assembly, options)).map(s => s.text).join('\n')
  assert.doesNotMatch(stale, /标准差|新授权的口径/)
  assert.match(await firstRequest(ctx, agent, '/semantic 标准差', 2), /新授权的口径/)
  assert.equal(calls, 3)
})

test('live bundle calls the host with scoped arguments and never falls back to fixtures', async t => {
  const { ctx, bind, create, assemble, call } = await setup(t)
  const a = await create('live-session')
  const other = await create('other')
  const file = process.env.VYTHRA_TEST_SEMANTIC_CONFIG
  const { DataSemanticHost } = await import('../../../src/main/libs/dsh/dataSemantic.ts')
  const host = new DataSemanticHost()
  const grant = file ? await host.bind(a.id, file) : crypto.randomUUID()
  const requests = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const payload = JSON.parse(raw)
    requests.push([req.url, req.headers.authorization, payload])
    try {
      const result = file ? await host.dispatch(payload, new AbortController().signal) : { model: 'test' }
      res.end(JSON.stringify({ ok: true, result }))
    } catch (error) {
      res.writeHead(400).end(JSON.stringify({ ok: false, error: error.message }))
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const previous = { ...process.env }
  t.after(() => {
    host.revoke()
    server.close()
    for (const key of ['LOBSTERAI_DSH_BRIDGE_URL', 'LOBSTERAI_DSH_BRIDGE_SECRET']) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  })
  process.env.LOBSTERAI_DSH_BRIDGE_URL = 'http://127.0.0.1:' + server.address().port
  process.env.LOBSTERAI_DSH_BRIDGE_SECRET = 'local-test'
  assert.equal(await bind(a.id, 'live'), 400)
  assert.equal(await bind(a.id, 'live', grant), 200)
  const prompt = await assemble(a)
  assert.match(prompt.text, /DataSemantic/)
  assert.ok(!prompt.text.includes(grant))
  assert.deepEqual((await assemble(other)).names, [])
  await firstRequest(ctx, a, '/semantic 成绩', 1)
  const discover = await call(a, 'semantic_discover')
  assert.equal(discover.isError, false, JSON.stringify(discover))
  assert.equal(discover.value.mock, false)
  assert.deepEqual(requests[0], ['/dsh-bridge/semantic', 'Bearer local-test',
    { sessionId: a.id, grant, tool: 'semantic_discover', args: {} }])
  if (!file) {
    assert.equal(await bind(a.id, 'live', grant, { model: 'edu-v2', scope: 'bundle', v2: true, version: 'a'.repeat(12) }), 200)
    assert.match(await firstRequest(ctx, a, '/semantic 成绩', 1), /source/)
    await call(a, 'semantic_discover', { source: 'scores' })
    assert.equal(requests.at(-1)[2].args.source, 'scores')
  }
  if (file) {
    assert.equal(discover.value.catalog, 'context')
    const search = await call(a, 'semantic_resolve', { text: 'exam_demo' })
    assert.equal(search.isError, false, JSON.stringify(search))
    assert.equal(search.value.candidates.length, 1)
    const ref = search.value.candidates[0].ref
    const query = await call(a, 'semantic_query', { ref })
    assert.equal(query.isError, false, JSON.stringify(query))
    assert.equal(query.value.valid_avg, 40)
    assert.equal(query.value.valid_count, 2)
    assert.ok(query.value.executionId && query.value.planId)
    assert.doesNotMatch(JSON.stringify(query.value), /physical_sql|edu_analysis/)
    console.log('Live DataSemantic + PostgreSQL: valid_avg=40, valid_count=2')
    const next = await host.bind(a.id, join(dirname(file), 'plan.json'))
    await bind(a.id, 'live', next)
    await firstRequest(ctx, a, '/semantic 成绩', 2)
    const v2 = await call(a, 'semantic_discover')
    assert.equal(v2.value.catalog, 'v2')
    assert.equal(v2.value.measures[0].id, 'valid.avg')
    assert.equal((await call(a, 'semantic_query', { ref })).isError, true)
    const preview = await call(a, 'semantic_resolve', { text: '*' })
    assert.equal(preview.value.status, 'planned_only')
    assert.equal(preview.value.candidates, undefined)
    const { createGateway } = await import('../../../semantic-gateway/server.mjs')
    const folder = dirname(file)
    const policy = join(folder, 'grants.json')
    const token = randomBytes(32).toString('hex')
    writeFileSync(policy, JSON.stringify({ grants: [{ sha256: createHash('sha256').update(token).digest('hex'),
      user: 'demo', policy: 'pilot', expires: new Date(Date.now() + 120000), file: 'v2-client.json' }] }))
    const gateway = createGateway(policy)
    gateway.listen(0, '127.0.0.1')
    await once(gateway, 'listening')
    t.after(() => gateway.close())
    const config = JSON.parse(readFileSync(join(folder, 'v2-client.json')))
    const proxy = join(folder, 'proxy.json')
    writeFileSync(proxy, JSON.stringify({ ...config, source_id: undefined, token, gateway: true,
      url: 'http://127.0.0.1:' + gateway.address().port }))
    const live = await host.bind(a.id, proxy)
    await bind(a.id, 'live', live, host.summary(a.id))
    await firstRequest(ctx, a, '/semantic 成绩', 2)
    const resolve = async (dimension, text) => {
      const data = await call(a, 'semantic_resolve', { dimension, text })
      assert.equal(data.isError, false, JSON.stringify(data))
      return data.value.candidates[0].ref
    }
    const exam = await resolve('exam', 'demo')
    const school = await resolve('school', 'b')
    const measures = ['valid.avg', 'valid.count']
    const grouped = await call(a, 'semantic_query', { measures, filters: [exam], group_by: ['school'],
      order_by: 'valid.avg', direction: 'desc', rank: true })
    assert.equal(grouped.isError, false, JSON.stringify(grouped))
    assert.deepEqual(grouped.value.rows, [['b', 80, 1, 1], ['a', 0, 1, 2]])
    const filtered = await call(a, 'semantic_query', { measures, filters: [exam, school] })
    assert.equal(filtered.isError, false, JSON.stringify(filtered))
    assert.deepEqual(filtered.value.rows, [[80, 1]])
    assert.deepEqual((await host.snapshot(a.id, proxy)).rows, [[80, 1]])
    writeFileSync(policy, '{"grants":[]}')
    await assert.rejects(host.snapshot(a.id, proxy))
    assert.equal((await call(a, 'semantic_discover')).isError, true)
  }
  server.close()
  assert.equal((await call(a, 'semantic_discover')).isError, true)
})

if (process.env.STUDIO_TEST_URL) test('Studio binding → Vythra → Cordis → Wren → PostgreSQL', async t => {
  const url = process.env.STUDIO_TEST_URL
  const token = process.env.STUDIO_TEST_KEY
  const headers = { 'content-type': 'application/json' }
  async function api(path, method, body, status = 200) {
    const response = await fetch(url + '/studio/api' + path, { method, headers, body: JSON.stringify(body) })
    const data = await response.json()
    assert.equal(response.status, status, path + ': ' + JSON.stringify(data.error))
    if (path === '/login') headers.cookie = response.headers.get('set-cookie').split(';')[0]
    return data
  }
  const login = await api('/login', 'POST', { password: process.env.STUDIO_TEST_PASSWORD })
  const release = (await api('/bundles', 'GET')).bundles.find(b => b.bundle_id === 'test-v2')
  assert.deepEqual(release.available_sources, ['test'])
  const path = '/bundles/test-v2/execution'
  const body = { source_id: 'test', expected: null, manifest_hash: release.manifest_hash }
  await api(path, 'PUT', body, 403)
  headers['x-studio-csrf'] = login.csrf
  let binding
  if (process.env.VYTHRA_TEST_STUDIO_BROWSER) {
    const { chromium } = await import('playwright')
    const browser = await chromium.launch({ channel: process.env.VYTHRA_TEST_STUDIO_BROWSER, headless: true })
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
      page.setDefaultTimeout(12000)
      await page.goto(url + '/studio/')
      await page.locator('#password').fill(process.env.STUDIO_TEST_PASSWORD)
      await page.getByRole('button', { name: '进入工作台' }).click()
      await page.getByText('已发布版本', { exact: true }).first().click()
      const button = page.locator('[data-action="bind-source"][data-id="test-v2"]')
      await button.click()
      await page.locator('#execution-source').selectOption('test')
      await page.getByRole('button', { name: '保存绑定' }).click()
      await page.locator('#modal').waitFor({ state: 'hidden' })
      await page.reload()
      binding = (await api('/bundles', 'GET')).bundles.find(b => b.bundle_id === 'test-v2').binding
      assert.equal(binding.source_id, 'test')
    } finally { await browser.close() }
  } else {
    binding = (await api(path, 'PUT', body)).binding
  }
  await api(path, 'PUT', body, 409)
  const query = { bundle_id: release.bundle_id, binding_id: binding.binding_id,
    manifest_hash: release.manifest_hash, semantic_sql: 'SELECT COUNT(*) FROM student_subject_score' }
  const internal = (suffix, json) => fetch(url + '/internal/v1/' + suffix, { method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(json) })
  assert.equal((await internal('query', { ...query, source_id: 'test' })).status, 422)
  assert.equal((await internal('query', { ...query, physical_sql: 'SELECT 1' })).status, 422)
  assert.equal((await internal('query', { ...query, manifest_hash: 'a'.repeat(64) })).status, 409)
  assert.equal((await internal('execute', { source_id: 'test', physical_sql: 'SELECT 1' })).status, 403)
  const { SemanticWorkspace } = await import('../../../dist-electron/main/libs/dsh/semanticWorkspace.js')
  const { DataSemanticHost } = await import('../../../dist-electron/main/libs/dsh/dataSemantic.js')
  const dir = mkdtempDisposableSync(join(tmpdir(), 'studio-smoke-'))
  t.after(() => dir.remove())
  const workspace = new SemanticWorkspace({
    root: dir.path, owner: () => 'test', allowed: () => true, session: () => ({ agentId: 'main' }),
    bootstrap: () => ({ scheduler: { listTasks: () => [] } }),
    cipher: { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s), decryptString: b => b.toString() },
  })
  const connection = { url, token, gateway: false }
  const list = await workspace.invoke({ action: 'discover', agent: 'main', connection })
  const option = list.options.find(o => o.bundle_id === 'test-v2')
  assert.equal(option.binding_id, binding.binding_id)
  assert.equal(option.source_id, undefined)
  const saved = await workspace.invoke({ action: 'configure', agent: 'main', option, connection })
  assert.equal(saved.catalog.executionConfigured, true)
  await workspace.invoke({ action: 'select', agent: 'main', dataset: saved.datasets[0].id })
  const { ctx, bind, create, call } = await setup(t)
  const agent = await create('studio-session')
  const selection = workspace.selection(agent.id, 'main')
  const host = new DataSemanticHost()
  const grant = await host.bind(agent.id, selection.file, selection.check, selection.config())
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    try {
      const result = await host.dispatch(JSON.parse(raw), new AbortController().signal)
      res.end(JSON.stringify({ ok: true, result }))
    } catch (error) {
      res.writeHead(400).end(JSON.stringify({ ok: false, error: error.message }))
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); host.revoke() })
  process.env.LOBSTERAI_DSH_BRIDGE_URL = 'http://127.0.0.1:' + server.address().port
  process.env.LOBSTERAI_DSH_BRIDGE_SECRET = 'isolated'
  assert.equal(await bind(agent.id, 'live', grant, host.summary(agent.id)), 200)
  await firstRequest(ctx, agent, '/semantic 成绩', 1)
  const source = 'student_subject_score'
  const resolved = await call(agent, 'semantic_resolve', { source, dimension: 'exam', text: 'demo' })
  assert.equal(resolved.isError, false, JSON.stringify(resolved))
  const args = { source, measures: ['valid.avg', 'valid.count'], filters: [resolved.value.candidates[0].ref] }
  const result = await call(agent, 'semantic_query', args)
  assert.equal(result.isError, false, JSON.stringify(result))
  assert.deepEqual(result.value.rows, [[40, 2]])
  const grouped = await call(agent, 'semantic_query', { ...args, group_by: ['school'], order_by: 'valid.avg', direction: 'desc', rank: true })
  assert.deepEqual(grouped.value?.rows, [['b', 80, 1, 1], ['a', 0, 1, 2]], JSON.stringify(grouped))
  assert.deepEqual((await host.snapshot(agent.id, selection.file)).rows, grouped.value.rows)
  await api(path, 'PUT', { ...body, source_id: null, expected: binding.binding_id })
  assert.equal((await internal('query', query)).status, 409)
  await assert.rejects(host.snapshot(agent.id, selection.file))
  assert.equal((await call(agent, 'semantic_query', args)).isError, true)
  console.log('PostgreSQL aggregate', result.value.rows, 'ranking', grouped.value.rows, 'revocation OK')
})

// Opt in only on the local edu-v2 deployment. No workspace configuration or query rows are persisted.
if (process.env.VYTHRA_SEMANTIC_TEST_8090_TOKEN) test('8090 real edu-v2 discovery, resolution and execution', async t => {
  const { DataSemanticHost } = await import('../../../src/main/libs/dsh/dataSemantic.ts')
  const url = 'http://127.0.0.1:8090'
  const token = process.env.VYTHRA_SEMANTIC_TEST_8090_TOKEN
  const releases = await fetch(url + '/internal/v1/bundles', {
    headers: { authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(6000),
  })
  assert.equal(releases.status, 200)
  const release = (await releases.json()).bundles.find(b => b.bundle_id === 'edu-v2')
  assert.ok(release?.binding_id, 'edu-v2 needs a Studio execution binding')
  const { bundle_id, manifest_hash, binding_id } = release
  const { ctx, bind, create, call } = await setup(t, false, true)
  const agent = await create('edu-integration')
  const host = new DataSemanticHost()
  const grant = await host.bind(agent.id, 'in-memory', undefined, {
    url, token, bundle_id, manifest_hash, binding_id, scope: 'bundle', model: bundle_id,
  })
  const secret = randomBytes(32).toString('hex')
  const requests = []
  const server = createServer(async (req, res) => {
    if (req.url !== '/dsh-bridge/semantic' || req.headers.authorization !== 'Bearer ' + secret) {
      res.writeHead(403).end()
      return
    }
    try {
      let raw = ''
      for await (const chunk of req) raw += chunk
      const payload = JSON.parse(raw)
      requests.push(payload.tool)
      const result = await host.dispatch(payload, AbortSignal.timeout(45000))
      res.end(JSON.stringify({ ok: true, result }))
    } catch (error) {
      res.writeHead(400).end(JSON.stringify({ ok: false, error: error.message }))
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const bridge = { LOBSTERAI_DSH_BRIDGE_URL: 'http://127.0.0.1:' + server.address().port, LOBSTERAI_DSH_BRIDGE_SECRET: secret }
  for (const [key, value] of Object.entries(bridge)) {
    const prior = process.env[key]
    process.env[key] = value
    t.after(() => { if (prior === undefined) delete process.env[key]; else process.env[key] = prior })
  }
  t.after(() => { server.close(); host.revoke() })
  assert.equal(await bind(agent.id, 'live', grant, host.summary(agent.id)), 200)
  const plain = await firstStep(ctx, agent, '翻译选段', 1, '[Selected text excerpts]\n> Use /semantic here\n')
  assert.ok(!plain.decision.messages.some(m => m.source?.kind === 'skill-invocation'))
  agent.allowed = new Set(['docx'])
  await firstRequest(ctx, agent, '/semantic 查看成绩', 2)
  assert.equal((await call(agent, 'semantic_discover')).isError, true)
  assert.equal(requests.length, 0)
  agent.allowed = new Set(['semantic'])
  const source = 'v_subject_dispersion'
  const dimension = 'education.exam_batch'
  const measures = ['education.subject_dispersion.sample_stdev', 'education.subject_dispersion.average_score']
  const group_by = ['education.school', 'education.subject']
  const prompt = await firstRequest(ctx, agent, '/semantic 2027届高三11月期中各学校各科平均分与样本标准差', 3)
  assert.ok(measures.every(id => prompt.includes(id)), 'missing projected measure definitions')
  assert.ok(requests.length >= 2 && requests.every(tool => tool === 'semantic_discover'))
  const resolved = await call(agent, 'semantic_resolve', { source, dimension, text: '2027届高三11月期中' })
  assert.equal(resolved.isError, false, 'semantic_resolve failed')
  assert.equal(resolved.value.candidates.length, 1)
  const ref = resolved.value.candidates[0].ref
  const query = await call(agent, 'semantic_query', { source, measures, group_by, filters: [ref], limit: 1 })
  assert.equal(query.isError, false, 'semantic_query failed')
  const result = query.value
  assert.ok(!result.mock && result.executionId && result.planId && result.version === manifest_hash)
  assert.equal(result.model, bundle_id)
  assert.deepEqual(result.source_grain, [dimension, ...group_by])
  assert.deepEqual(result.group_by, group_by)
  assert.ok(result.filters.length === 1 && !result.filters[0].includes(ref))
  assert.equal(result.rows.length, 1)
  assert.ok(result.rows[0].slice(-2).every(v => v != null && Number.isFinite(Number(v))))
  t.diagnostic('edu-v2: ' + requests.join(' → ') + ', rows=' + result.rows.length + ', truncated=' + result.truncated)
  agent.picked = ['semantic']
  assert.ok((await firstRequest(ctx, agent, '各学校各科标准差 ' + source, 4)).includes(measures[0]))
  await firstRequest(ctx, agent, '普通对话', 5)
  assert.equal((await call(agent, 'semantic_discover')).isError, true)
})

async function setup(t, ptc = false, withSkills = false) {
  const ctx = new Context()
  const agents = new Map()
  let route
  ctx.provide('sessionProjections', { register: async () => ({ stateOf: () => ({ sections: [] }) }) })
  ctx.provide('agents', { list: () => [...agents.values()], get: id => agents.get(id) })
  ctx.provide('connection', { fetch: { register: value => { route = value } } })
  ctx.provide('workingDirectory', { host: () => undefined, ensure: async () => '/workspace' })
  for (const service of [SystemPrompt, ToolsService]) await ctx.plugin(service, {})
  await ctx.plugin(SkillRegistry, {})
  const policy = {
    bundledDir: fileURLToPath(new URL('../../../SKILLs/', import.meta.url)), bundledIds: new Set(['semantic']),
  }
  let invalidateSkills = () => {}
  ctx.skills.registerProvider(control => {
    invalidateSkills = control.invalidate
    return {
      name: 'lobsterai-skills',
      async list({ scope }) {
        return discoverLobsterSkills([], policy, scope?.allowed ?? null, { selectedSkillIds: scope?.selected })
      },
      async get(candidate) {
        if (candidate?.name !== 'semantic') return undefined
        return { ...candidate, content: semanticSkillContent }
      },
    }
  })
  let registry
  if (ptc) {
    await ctx.plugin({
      inject: ['tools', 'systemPrompt'],
      apply(context) {
        registry = new PtcToolRegistry(context, { name: 'run_code', runtime: { language: 'typescript' } })
        registry.mountRoot()
      },
    })
  } else await ctx.plugin(native)
  const fiber = ctx.plugin(plugin)
  await fiber
  assert.equal(route.path, '/api/vythra/semantic/session')
  if (withSkills) await ctx.plugin(toolSkill, { catalogDescriptionMaxLength: 100 })
  const scopes = []
  let loopCtx
  await ctx.plugin({ inject: ['tools'], apply(context) { loopCtx = context } })
  t.after(async () => {
    await fiber.dispose()
    for (const scope of scopes.reverse()) await scope.dispose()
  })
  async function create(id, parent) {
    const agent = {
      id,
      selectForTurn(raw) {
        this.selected = resolveSelectedSkillIdsForTurn(raw, this.picked)
        this.picked = []
        invalidateSkills()
      },
      session: Session.fromData(new ArraySessionData({
        header: { id, origin: parent ? 'subagent' : 'user' }, events: [], inheritedEventCount: 0,
      }), { mode: 'create' }),
    }
    const scope = createScope(loopCtx, agent, { parent })
    scopes.push(scope)
    agent.ctx = scope.ctx
    agents.set(id, agent)
    await ctx.parallel('agent/created', { agent })
    return agent
  }
  async function bind(sessionId, dataset, grant, summary) {
    const body = JSON.stringify({ action: dataset ? 'bind' : 'unbind', sessionId, dataset, grant, summary })
    const response = await route.fetch(new Request('http://localhost' + route.path, { method: 'POST', body }))
    return response.status
  }
  async function assemble(agent) {
    const assembly = await ctx.systemPrompt.assemble({ session: agent.session, scope: agent })
    return { names: assembly.tools.map(tool => tool.name).sort(), text: JSON.stringify(renderContextSections(assembly)) }
  }
  async function call(agent, name, args = {}) {
    const batch = await ctx.tools.execute({
      agent, signal: new AbortController().signal,
      calls: [{ type: 'tool-call', id: crypto.randomUUID(), name, arguments: JSON.stringify(args) }],
    })
    return batch.results[0].result
  }
  return { ctx, create, bind, assemble, call, fiber, registry }
}

test('PTC bindings stay scoped and withdraw on unbind', async t => {
  const { registry, create, bind } = await setup(t, true)
  const a = await create('a')
  const b = await create('b')
  await bind('a', 'north')
  assert.equal(registry.bindings(a).length, 3)
  assert.deepEqual(registry.bindings(b), [])
  await bind('a')
  assert.deepEqual(registry.bindings(a), [])
})

test('stale tool handles reject reuse, cancellation and wrong agent', async t => {
  const { ctx, create, bind } = await setup(t)
  const a = await create('a')
  const b = await create('b')
  await bind('a', 'north')
  await bind('b', 'north')
  const tool = ctx.tools.get('semantic_discover', a)
  const signal = new AbortController().signal
  await assert.rejects(tool.execute({}, { agent: b, signal }), /失效/)
  await assert.rejects(tool.execute({}, { agent: a, signal: AbortSignal.abort() }), { name: 'AbortError' })
  await bind('a')
  await assert.rejects(tool.execute({}, { agent: a, signal }), /失效/)
})

test('native tool schemas and prompt are scoped before and after agent creation', async t => {
  const { create, bind, assemble, call } = await setup(t)
  assert.equal(await bind('a', 'north'), 200)
  const a = await create('a')
  const b = await create('b')
  const idle = await create('idle')
  assert.equal(await bind('b', 'south'), 200)
  const [north, south, off] = await Promise.all([a, b, idle].map(assemble))
  assert.deepEqual(north.names, ['semantic_discover', 'semantic_query', 'semantic_resolve'])
  assert.deepEqual(south.names, north.names)
  assert.match(north.text, /北区/)
  assert.doesNotMatch(north.text, /南区/)
  assert.match(south.text, /南区/)
  assert.deepEqual(off, { names: [], text: '[]' })
  assert.equal((await call(idle, 'semantic_discover')).isError, true)
  const catalog = await call(a, 'semantic_discover')
  assert.equal(catalog.isError, false, JSON.stringify(catalog))
  assert.equal(catalog.value.mock, true)
})

test('references cannot cross sessions, rebinding or revocation', async t => {
  const { create, bind, call, assemble } = await setup(t)
  const a = await create('a')
  const b = await create('b')
  await Promise.all([bind('a', 'north'), bind('b', 'south')])
  const choices = await Promise.all([a, b].map(agent => call(agent, 'semantic_resolve', { text: '考试' })))
  const [refA, refB] = choices.map(result => {
    assert.equal(result.isError, false, JSON.stringify(result))
    assert.equal(result.value.candidates.length, 2)
    return result.value.candidates[0].ref
  })
  const query = (agent, exam_ref) => call(agent, 'semantic_query', { exam_ref })
  await bind('a', 'north')
  const north = await query(a, refA)
  assert.equal(north.value.valid_avg, 40)
  assert.equal(north.value.valid_count, 2)
  assert.equal((await query(b, refB)).value.valid_avg, 75)
  assert.equal((await query(b, refA)).isError, true)
  await bind('a', 'south')
  assert.equal((await query(a, refA)).isError, true)
  await bind('a')
  assert.deepEqual((await assemble(a)).names, [])
  assert.equal((await query(a, refA)).isError, true)
  assert.equal((await query(b, refB)).value.valid_avg, 75)
})

test('child scopes, disposal and plugin unload do not retain access', async t => {
  const { ctx, create, bind, assemble, fiber } = await setup(t)
  const root = await create('root')
  const child = await create('child', root)
  assert.equal(await bind('root', 'unknown'), 400)
  await bind('root', 'north')
  assert.equal(await bind('child', 'north'), 400)
  assert.deepEqual(await assemble(child), { names: [], text: '[]' })
  await ctx.parallel('agent/disposed', { agent: root })
  assert.deepEqual(await assemble(root), { names: [], text: '[]' })
  const resumed = await create('root')
  assert.deepEqual((await assemble(resumed)).names, [])
  await bind('root', 'south')
  await fiber.dispose()
  assert.deepEqual(await assemble(resumed), { names: [], text: '[]' })
})
