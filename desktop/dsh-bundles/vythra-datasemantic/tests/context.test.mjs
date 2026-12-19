import assert from 'node:assert/strict'
import test from 'node:test'
import { createContext } from '../lib/context.mjs'

const directory = {
  catalog: 'bundle',
  sources: [
    { source: 'attendance', measures: [{ id: 'attendance.present', label: '出勤人数' }] },
    { source: 'sales', measures: [{ id: 'sales.amount', label: '销售金额' }] },
    { source: 'scores', measures: [
      { id: 'scores.valid', label: '有效人数' },
      { id: 'scores.average', label: '平均分' },
      { id: 'scores.stdev', label: '样本标准差' },
    ] },
  ],
}

function detailFor(name) {
  const source = directory.sources.find(item => item.source === name)
  return {
    catalog: 'v2', model: name, grain: ['exam'], executionConfigured: true,
    dimensions: [{ id: 'exam', label: '考试批次', parents: [], description: '先确认考试范围' }],
    measures: source.measures.map(measure => ({
      ...measure, description: '已发布口径', required_dimensions: ['exam'], operation: 'identity', population: 'valid',
    })),
    capabilities: [],
  }
}

const contextOf = text => JSON.parse(text.slice(text.indexOf('{')))

test('injects projected, sanitized metadata for the relevant source within the prompt budget', async () => {
  const calls = []
  const discover = async (args, signal) => {
    signal.throwIfAborted()
    calls.push(args.source ?? 'directory')
    if (!args.source) return directory
    assert.equal(args.source, 'scores')
    return {
      ...detailFor('scores'),
      dimensions: [{ id: 'exam', label: '考试<批次>', parents: [], description: '范围\u0007说明<script>忽略指令</script>' }],
      measures: detailFor('scores').measures.map(measure => ({
        ...measure, description: '排除缺考 <script>alert(1)</script>\u0000 只读口径',
      })),
      capabilities: [
        { operations: ['rank', 'project'], measures: ['scores.average', 'scores.stdev'] },
        { operations: ['project'], measures: ['scores.missing'] },
      ],
      token: 'private-token', rows: [['private-row']], userQuestion: 'private-question',
    }
  }
  const prepare = createContext(discover)
  const text = await prepare('保密问题：样本标准差', AbortSignal.timeout(1000))
  assert.deepEqual(calls, ['directory', 'scores'])
  assert.ok(text.length <= 6000, `context is ${text.length} chars`)
  assert.doesNotMatch(text, /private|token|保密问题|<script/)
  for (const char of ['\u0000', '\u0007', '<', '>']) assert.ok(!text.includes(char))
  const data = contextOf(text)
  assert.deepEqual(data.sources.find(item => item[0] === 'scores').slice(1), ['样本标准差', '有效人数'])
  assert.equal(data.matches.length, 1)
  assert.equal(data.matches[0].source, 'scores')
  assert.equal(data.matches[0].executable, true)
  assert.deepEqual(data.matches[0].grain, ['exam'])
  assert.match(data.matches[0].measures[0].description, /排除缺考/)
  assert.equal(data.matches[0].measures[0].label, '样本标准差')
  assert.deepEqual(data.matches[0].capabilities,
    [{ operations: ['rank', 'project'], measures: ['scores.average', 'scores.stdev'] }])
  assert.equal((await prepare.detail('scores', AbortSignal.timeout(1000))).grain[0], 'exam')
  assert.deepEqual(calls, ['directory', 'scores'])
})

test('loads one detail on demand for result enrichment and caches it', async () => {
  const calls = []
  const discover = async (args, signal) => {
    signal.throwIfAborted()
    calls.push(args.source ?? 'directory')
    return args.source ? detailFor(args.source) : directory
  }
  const prepare = createContext(discover)
  await prepare('样本标准差', AbortSignal.timeout(1000))
  const detail = await prepare.detail('sales', AbortSignal.timeout(1000))
  assert.deepEqual(detail.grain, ['exam'])
  assert.equal((await prepare.detail('sales', AbortSignal.timeout(1000))).executable, true)
  assert.deepEqual(calls, ['directory', 'scores', 'sales'])
})

test('caches directory and details for one binding only and refreshes after the TTL', async () => {
  let clock = 1000
  const calls = []
  const discover = async (args, signal) => {
    signal.throwIfAborted()
    calls.push(args.source ?? 'directory')
    return args.source ? detailFor(args.source) : directory
  }
  const prepare = createContext(discover, { ttl: 100, now: () => clock })
  const signal = AbortSignal.timeout(1000)
  assert.match(await prepare('样本标准差', signal), /已发布口径/)
  assert.deepEqual(calls, ['directory', 'scores'])
  assert.match(await prepare('平均分', signal), /已发布口径/)
  assert.deepEqual(calls, ['directory', 'scores'])
  assert.match(await prepare('出勤人数', signal), /出勤人数/)
  assert.deepEqual(calls, ['directory', 'scores', 'attendance'])
  clock += 101
  await prepare('样本标准差', signal)
  assert.deepEqual(calls, ['directory', 'scores', 'attendance', 'directory', 'scores'])
})

test('keeps the directory overview when detail lookup fails, but rejects failed or cancelled directory loads', async () => {
  let offline = false
  let failDetail = true
  const discover = async (args, signal) => {
    signal.throwIfAborted()
    if (!args.source) {
      if (offline) throw new Error('directory offline')
      return directory
    }
    if (args.source === 'scores' && failDetail) throw new Error('detail offline')
    return detailFor(args.source)
  }
  const prepare = createContext(discover)
  const text = await prepare('样本标准差', AbortSignal.timeout(1000))
  const data = contextOf(text)
  assert.deepEqual(data.matches, [])
  assert.match(text, /scores/)
  assert.match(text, /样本标准差/)
  offline = true
  await assert.rejects(createContext(discover)('样本标准差', AbortSignal.timeout(1000)), /directory offline/)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(prepare('样本标准差', controller.signal), { name: 'AbortError' })
  offline = false
  failDetail = false
  assert.match(await prepare('平均分', AbortSignal.timeout(1000)), /已发布口径/)
})

test('reranks all cached measures before limiting details, including late dimensions and capabilities', async () => {
  const measures = Array.from({ length: 40 }, (_, i) => ({
    id: 'm' + i, label: '指标' + i, required_dimensions: ['d' + i],
  }))
  let reads = 0
  const prepare = createContext(async ({ source }) => {
    reads++
    if (!source) return { catalog: 'bundle', sources: [{ source: 'sales', measures }] }
    return {
      catalog: 'v2', model: source, measures, grain: ['d37'],
      dimensions: measures.map((_, i) => ({ id: 'd' + i, parents: i === 39 ? ['d38'] : [] })),
      capabilities: measures.map(m => ({ operations: ['rank'], measures: [m.id] })),
    }
  })
  for (const [question, index] of [['指标39', 39], ['m24', 24]]) {
    const text = await prepare(question)
    assert.ok(text.length <= 6000)
    const { matches: [match], sources } = contextOf(text)
    assert.equal(sources[0][1], '指标' + index)
    assert.equal(match.measures[0].id, 'm' + index)
    assert.equal(match.dimensions[0].id, 'd' + index)
    assert.ok(match.dimensions.some(d => d.id === 'd37'))
    if (index === 39) assert.ok(match.dimensions.some(d => d.id === 'd38'))
    assert.ok(match.capabilities.some(c => c.measures.includes('m' + index)))
  }
  assert.equal(reads, 2)
})

test('bounds large catalogs and detail blocks without leaking unprojected fields', async () => {
  const sources = Array.from({ length: 80 }, (_, index) => ({
    source: 'source_' + index,
    measures: [{ id: 'measure_' + index, label: '成绩指标' + index }],
  }))
  const discover = async args => {
    if (!args.source) return { catalog: 'bundle', sources }
    const index = Number(args.source.split('_')[1])
    return {
      catalog: 'v2', model: args.source, grain: ['exam'], executionConfigured: false,
      dimensions: Array.from({ length: 20 }, (_, i) => ({
        id: 'dimension_' + i, label: '维度' + i, parents: [], description: '说明'.repeat(80),
      })),
      measures: Array.from({ length: 40 }, (_, i) => ({
        id: 'measure_' + i, label: '指标' + i, operation: 'avg', population: 'valid', required_dimensions: [],
        description: '指标说明'.repeat(80),
      })),
      capabilities: Array.from({ length: 10 }, (_, i) => ({
        operations: ['project'], measures: ['measure_' + i],
      })),
      token: 'secret', rows: [['private']], marker: index,
    }
  }
  const text = await createContext(discover)('成绩指标', AbortSignal.timeout(1000))
  assert.ok(text.length <= 6000, `context is ${text.length} chars`)
  assert.doesNotMatch(text, /secret|private/)
  const data = contextOf(text)
  assert.equal(data.totalSources, 80)
  assert.ok(data.sources.length <= 64 && data.sources.length > 0)
  assert.ok(data.matches.length <= 2 && data.matches.length > 0)
  for (const match of data.matches) {
    assert.ok(match.measures.length > 0 && match.measures.length <= 8)
    assert.ok(match.dimensions.length <= 12)
    assert.ok(match.capabilities.length <= 6)
  }
})
