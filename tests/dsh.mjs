import { _electron as electron } from 'playwright'
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const data = await mkdtemp(join(tmpdir(), 'vythra-dsh-'))
const key = 'test-' + crypto.randomUUID()
const requests = []
const server = createServer(async (req, res) => {
  let body = ''
  for await (const part of req) body += part
  const request = JSON.parse(body)
  if (
    req.url != '/v1/chat/completions' ||
    req.headers.authorization !== 'Bearer ' + key ||
    request.model !== 'vy-chat'
  ) {
    res.writeHead(401)
    res.end()
    return
  }
  if (!request.stream) {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }))
    return
  }
  requests.push(request)
  const cancelling = requests.length === 3
  const text = '真实引擎回放 ' + requests.length
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const content of [text.slice(0, 3), text.slice(3), null]) {
    if (res.destroyed) return
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'test',
          object: 'chat.completion.chunk',
          created: 12345,
          model: 'vy-chat',
          choices: [
            { index: 0, delta: { role: 'assistant', content }, finish_reason: content ? null : 'stop' },
          ],
        }) +
        '\n\n',
    )
    // Keep the cancellation fixture streaming until the client stops it.
    if (cancelling) return
    await new Promise((r) => setTimeout(r, 200))
  }
  res.end('data: [DONE]\n\n')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
delete env.VYTHRA_DEV
delete env.VYTHRA_DEMO
const click = (name) => page.getByRole('button', { name, exact: true }).click()
let app, page
async function launch() {
  app = await electron.launch({ args: ['.', '--user-data-dir=' + data], env })
  app
    .process()
    .stderr.on('data', (chunk) => console.log(String(chunk).replaceAll(key, '***').slice(0, 550)))
  page = await app.firstWindow()
  await page.waitForLoadState('load')
  await page.evaluate(() => {
    window.updates = []
    window.vythra.subscribe((s) => window.updates.push(s))
  })
}
async function send(prompt) {
  await page.getByRole('textbox', { name: '任务' }).fill(prompt)
  await click('发送')
}
async function finish(count) {
  await page.waitForFunction(
    (count) => {
      const s = window.updates.at(-1)
      return (
        s?.turns.length === count && ['completed', 'cancelled', 'failed'].includes(s.turns.at(-1).phase)
      )
    },
    count,
    { timeout: 160000 },
  )
  const session = await page.evaluate(() => window.updates.at(-1))
  const t = session.turns.at(-1)
  console.log('turn', count, t.phase, t.text)
  return t
}
try {
  await launch()
  const value = {
    name: 'Local',
    baseURL: 'http://127.0.0.1:' + server.address().port + '/v1',
    model: 'vy-chat',
    key,
    id: '',
  }
  await click('设置')
  await page.getByLabel('配置名称').fill(value.name)
  await page.getByLabel('服务地址', { exact: false }).fill(value.baseURL)
  await page.getByLabel('模型 ID').fill(value.model)
  await page.getByLabel('API Key').fill(value.key)
  await click('测试连接')
  await page.getByText('连接成功', { exact: true }).waitFor()
  await click('保存并启用')
  await page.getByText('已保存，新会话将使用此模型').waitFor()
  await page.screenshot({ path: 'test-results/models.png' })
  await click('关闭设置')
  const prefs = await page.evaluate(() => window.vythra.models({ type: 'list' }))
  assert(prefs.installed && prefs.models[0].hasKey)
  assert(!JSON.stringify(prefs).includes(key))
  console.log('model configured')
  await send('hello 1')
  assert.equal((await finish(1)).text, '真实引擎回放 1')
  assert(await page.evaluate(() => window.updates.some((s) => s.turns[0].text === '真实引')))
  await app.close()
  assert(!(await readFile(join(data, 'vythra.sqlite'))).includes(key))
  await launch()
  const saved = await page.evaluate(() => window.vythra.snapshot())
  assert.equal(saved[0].turns[0].text, '真实引擎回放 1')
  await page.locator('nav').getByText('hello 1').click()
  await send('hello 2')
  assert.equal((await finish(2)).text, '真实引擎回放 2')
  assert(JSON.stringify(requests[1].messages).includes('hello 1'))
  await send('cancel')
  await page.waitForFunction(() => window.updates.at(-1)?.turns[2]?.text)
  await click('停止')
  assert.equal((await finish(3)).phase, 'cancelled')
  assert(
    requests.every(
      (req) =>
        req.tools?.length === 3 &&
        ['vythra_mcp', 'vythra_read', 'vythra_write'].every((name) =>
          req.tools.some((t) => t.function.name === name),
        ),
    ),
  )
  console.log('DSH + SQLite restart, context, streaming, cancellation passed')
} finally {
  await app?.close()
  server.closeAllConnections()
  server.close()
}
