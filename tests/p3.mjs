import { _electron as electron } from 'playwright'
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { mkdtemp, mkdir } from 'node:fs/promises'

import { tmpdir } from 'node:os'
import { join } from 'node:path'

const data = await mkdtemp(join(tmpdir(), 'vy-p3-'))
const workspace = join(data, '中文 project')
await mkdir(workspace)
let calls = 0,
  tool = '',
  offline = false,
  latest = '',
  out = ''
const server = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  if (req.url === '/mcp') {
    if (offline) {
      res.writeHead(503)
      return res.end()
    }
    const { id, method, params } = JSON.parse(body)
    if (!id) {
      res.writeHead(202)
      return res.end()
    }
    const result =
      method === 'initialize'
        ? { protocolVersion: '2025-06-18', capabilities: { tools: {} } }
        : method === 'tools/list'
          ? { tools: [{ name: 'echo', description: 'p3_unique_echo', inputSchema: { type: 'object' } }] }
          : { content: [{ type: 'text', text: 'MCP_OK' }] }
    if (method === 'tools/call') {
      calls++
      assert.equal(params.arguments.value, 42)
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(JSON.stringify({ id, jsonrpc: '2.0', result }))
  }
  const messages = JSON.parse(body).messages
  const last =
    messages.findLast(
      (m) =>
        m.role === 'tool' ||
        (m.role === 'user' && /use-mcp|second project|default agent/.test(JSON.stringify(m.content))),
    ) ?? messages.at(-1)

  let name, args
  if (last.role === 'tool') out = JSON.stringify(last.content)
  else {
    latest = JSON.stringify(last.content)
    if (latest.includes('use-mcp')) {
      name = 'vythra_mcp'
      args = { tool, input: '{"value":42}' }
    }
  }
  const id = crypto.randomUUID()
  const delta = name
    ? {
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: 'call_' + id,
            type: 'function',
            function: { name, arguments: JSON.stringify(args) },
          },
        ],
      }
    : { role: 'assistant', content: '任务已结束' }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const d of [delta, {}])
    res.write(
      'data: ' +
        JSON.stringify({
          id,
          object: 'chat.completion.chunk',
          created: 12345,
          model: 'test',
          choices: [
            { index: 0, delta: d, finish_reason: d === delta ? null : name ? 'tool_calls' : 'stop' },
          ],
        }) +
        '\n\n',
    )
  res.end('data: [DONE]\n\n')
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
delete env.VYTHRA_DEMO
delete env.VYTHRA_DEV
const packaged = process.argv[2]
let app, page
async function boot() {
  app = await electron.launch({
    ...(packaged ? { executablePath: packaged } : {}),
    args: [...(packaged ? [] : ['.']), '--user-data-dir=' + data],
    env,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  await page.waitForLoadState()
  await app.evaluate(({ dialog }, workspace) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [workspace] })
  }, workspace)
}
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
let sent = 0
async function send(prompt) {
  sent++
  await page.getByRole('textbox', { name: '任务' }).fill(prompt)
  await click('发送')
}
async function wait(phase) {
  for (let i = 0; i < 450; i++) {
    const current = await page.evaluate(
      async () => (await window.vythra.snapshot()).at(-1)?.turns.at(-1)?.phase,
    )
    if (
      current === phase &&
      (phase !== 'completed' ||
        (await page.evaluate(async () =>
          (await window.vythra.snapshot()).reduce((n, s) => n + s.turns.length, 0),
        )) === sent)
    )
      return
    if (phase === 'approval' && current === 'completed' && latest.includes('use-mcp ' + sent))
      throw Error('missing approval ' + out)
    if (current === 'failed') throw Error('turn failed')
    await page.waitForTimeout(100)
  }
  throw Error('Timed out waiting for ' + phase)
}
try {
  await boot()
  await page.evaluate(
    (baseURL) =>
      window.vythra.models({ type: 'save', value: { name: 'Test', id: '', model: 'test', baseURL } }),
    'http://127.0.0.1:' + server.address().port + '/v1',
  )
  await page.reload()
  await page.getByTitle('选择工作区').click()

  await click('智能体与扩展')
  await click('新建智能体')
  await page.getByLabel('智能体名称').fill('测试助手')
  await click('研发')
  await page.getByLabel('智能体默认模型').selectOption({ index: 1 })
  await click('创建并切换')
  await page.getByText('测试助手', { exact: true }).last().waitFor()
  await click('关闭扩展')
  const agent = await page.getByLabel('当前智能体').inputValue()
  assert.notEqual(agent, 'default')
  await page.getByTitle('选择工作区').click()
  await click('智能体与扩展')
  await page.getByLabel('智能体指令').fill('ROLE_A')
  await page.getByLabel('长期记忆').fill('LONG_A')
  await page.getByLabel('项目记忆').fill('PROJECT_A')
  await click('保存配置')
  await page.getByText(/已保存/).waitFor()
  await click('技能')
  await page.getByRole('checkbox').first().check()
  await click('MCP 服务')
  await page.getByLabel('服务地址').fill('http://127.0.0.1:' + server.address().port + '/mcp')
  await click('添加并发现工具')
  await page.getByLabel('搜索扩展').fill('not-found')
  await page.getByText('匹配 0 项').waitFor()
  await page.getByLabel('搜索扩展').fill('echo')
  await click('启用匹配项')
  await page.getByText('1 / 1 项已启用').waitFor()
  await page.screenshot({ path: 'test-results/p3.png' })
  await click('技能')
  await click('本轮只用此技能')
  await page.getByText(/仅本轮 · 项目审阅/).waitFor()
  const manage = (action) =>
    page.evaluate(
      ({ agent, action, workspace }) => window.vythra.extensions({ agent, workspace, action }),
      { agent, action, workspace },
    )
  const service = (await manage({ type: 'list' })).servers[0]
  tool = service.tools[0].id
  await send('use-mcp 1')
  await wait('approval')
  assert.equal(calls, 0)
  for (const part of ['ROLE_A', 'LONG_A', 'PROJECT_A', '项目审阅', tool])
    assert(latest.includes(part), part)
  await click('允许一次')
  await wait('completed')
  assert.equal(calls, 1)
  assert(out.includes('MCP_OK'))
  await send('use-mcp 2')
  await wait('approval')
  await manage({ type: 'tool', id: service.id, tool, enabled: false })
  await click('允许一次')
  await wait('completed')
  await send('use-mcp 3')
  await wait('completed')
  assert(!latest.includes(tool))
  assert.equal(calls, 1)
  offline = true
  assert((await manage({ type: 'refresh', id: service.id })).servers[0].error)
  const other = join(data, 'second')
  await mkdir(other)
  await app.evaluate(({ dialog }, other) => {
    dialog.showOpenDialog = async () => ({ filePaths: [other] })
  }, other)
  await click('新建会话')
  await page.getByTitle('选择工作区').click()
  await send('second project')
  await wait('completed')
  assert(latest.includes('LONG_A') && !latest.includes('PROJECT_A'))
  await page.getByLabel('当前智能体').selectOption('default')
  await send('default agent')
  await wait('completed')
  assert(!latest.includes('LONG_A') && !latest.includes('项目审阅'))
  await app.close()
  await boot()
  const panel = await manage({ type: 'list' })
  assert.equal(panel.project, 'PROJECT_A')
  assert.equal(panel.agents.find((a) => a.id === agent).avatar, '研发')
  assert(panel.agents.find((a) => a.id === agent).providerId)
  console.log('P3 passed: agents, skills, memory, MCP, revocation, failure isolation, restart')
} catch (e) {
  console.error(
    await page
      ?.evaluate(async () => JSON.stringify(await window.vythra.snapshot()).slice(-1100))
      .catch(() => ''),
  )
  throw e
} finally {
  await app?.close()
  server.closeAllConnections()
  server.close()
}
