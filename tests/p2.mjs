import { _electron as electron } from 'playwright'
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const data = await mkdtemp(join(tmpdir(), 'vy-p2-'))
const workspace = join(data, '中文 project')
await mkdir(workspace)
await writeFile(join(workspace, 'README.md'), 'npm install\nnpm run dev\n')
const target = join(workspace, 'docs/setup.md')
const content = '# 安装步骤\n\n1. npm install\n2. npm run dev\n'
let source = 'README.md'
let reads = 0,
  writes = 0,
  answers = 0
const server = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const { messages } = JSON.parse(body)
  const last = messages.at(-1)
  let name, args
  if (last.role !== 'tool') {
    name = 'vythra_read'
    args = { path: source }
    reads++
  } else if (JSON.stringify(last.content).includes('npm install')) {
    name = 'vythra_write'
    args = { path: 'docs/setup.md', content }
    writes++
  } else {
    console.log('tool result', String(last.content).slice(0, 140))
    answers++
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
  page.setDefaultTimeout(60000)
  await page.waitForLoadState()
  await app.evaluate(({ dialog }, workspace) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [workspace] })
    const send = WebSocket.prototype.send
    WebSocket.prototype.send = function (...args) {
      globalThis.testSocket = this
      return send.apply(this, args)
    }
  }, workspace)
}
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
async function send(prompt) {
  await page.getByRole('textbox', { name: '任务' }).fill(prompt)
  await click('发送')
}
async function wait(phase) {
  for (let i = 0; i < 1250; i++) {
    const current = await page.evaluate(
      async () => (await window.vythra.snapshot())[0]?.turns.at(-1)?.phase,
    )
    if (current === phase) return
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
  await page.getByLabel('本次会话模型').waitFor()
  await page.screenshot({ path: 'test-results/aligned-home.png' })
  await click('拆解任务')
  assert((await page.getByLabel('任务', { exact: true }).inputValue()).includes('验收标准'))
  await page.getByTitle('选择工作区').click()
  await page.getByLabel('文件权限').selectOption('write')
  await send('读取 README，总结安装步骤，保存到 docs/setup.md')
  await wait('approval')
  await click('查看变更')
  await page.screenshot({ path: 'test-results/p2-approval.png' })
  await click('关闭详情')
  await click('拒绝')
  await wait('completed')
  assert(!existsSync(target))
  await send('请重新生成安装步骤')
  await wait('approval')
  await page.getByText('允许一次', { exact: true }).waitFor()
  await app.evaluate(() => globalThis.testSocket.close())
  await page.waitForTimeout(1500)
  await page.reload()
  await page
    .locator('nav')
    .getByText(/读取 README/)
    .click()
  await click('允许一次')
  await wait('completed')
  assert.equal(await readFile(target, 'utf8'), content)
  assert.equal(reads, 2)
  assert.equal(writes, 2)
  assert.equal(answers, 2)
  await page
    .getByRole('button', { name: /docs\/setup.md.*已写入/ })
    .last()
    .click()
  await click('预览')
  await page.getByRole('heading', { name: '安装步骤' }).waitFor()
  await page.getByRole('button', { name: '在文件夹中显示' }).waitFor()
  await page.screenshot({ path: 'test-results/p2-preview.png' })
  await click('关闭详情')
  await page.getByLabel('文件权限').selectOption('write')
  await send('在等待审批时停止')
  await wait('approval')
  await click('停止')
  await wait('cancelled')
  const stopped = await page.evaluate(async () => (await window.vythra.snapshot())[0].turns.at(-1))
  assert.equal(stopped.steps.at(-1).state, 'expired')
  assert.equal(await readFile(target, 'utf8'), content)
  await app.close()
  await boot()
  const sessions = await page.evaluate(() => window.vythra.snapshot())
  page.setDefaultTimeout(8000)
  await click('我的文件')
  await page.locator('nav').getByText('docs/setup.md').click()
  await click('预览')
  await page.getByRole('heading', { name: '安装步骤' }).waitFor()
  await click('关闭详情')
  await click('返回会话')
  const menu = () =>
    page
      .getByRole('button', { name: /^管理会话 / })
      .first()
      .click()
  await menu()
  await page.getByLabel('会话标题').fill('项目指南')
  await click('重命名')
  await page.locator('nav').getByText('项目指南').waitFor()
  await menu()
  await click('置顶')
  await click('搜索会话')
  await page.getByLabel('搜索内容').fill('等待审批时停止')
  await page.locator('nav').getByText('项目指南').waitFor()
  await menu()
  const exported = join(data, 'export.md')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath })
  }, exported)
  await click('导出 Markdown')
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  for (let i = 0; i < 50 && !existsSync(exported); i++) await page.waitForTimeout(100)
  assert((await readFile(exported, 'utf8')).includes('项目指南'))
  await menu()
  await click('移到回收站')
  await page.locator('nav').getByText('项目指南').waitFor({ state: 'hidden' })
  await page.reload()
  await click('回收站')
  await menu()
  await click('恢复会话')
  await click('返回会话')
  await page.locator('nav').getByText('项目指南').waitFor()
  const restored = await page.evaluate(async () => (await window.vythra.snapshot())[0])
  assert(restored.pinned && !restored.trashed && restored.title === '项目指南')
  assert.equal(sessions[0].turns[1].steps[1].state, 'done')
  assert.equal(reads, 3)
  assert.equal(sessions[0].turns[2].phase, 'cancelled')
  await page.locator('nav').getByText('项目指南').click()
  source = 'page.html'
  await writeFile(
    join(workspace, source),
    '<h2 onclick="void 0">静态页面</h2><script>window.badPreview=true</script><img src="missing.jpg">',
  )
  await send('预览网页')
  await wait('completed')
  await page.getByRole('button', { name: /page.html.*已读取/ }).click()
  await page.getByRole('heading', { name: '静态页面' }).waitFor()
  assert.equal(await page.locator('h2[onclick],img[src="missing.jpg"]').count(), 0)
  assert.equal(await page.evaluate(() => window.badPreview), undefined)
  await click('展开面板')
  await click('还原面板')
  await click('关闭详情')
  source = 'data.csv'
  await writeFile(join(workspace, source), 'name,qty\n"hello,world",42')
  await send('预览表格')
  await wait('completed')
  await page.getByRole('button', { name: /data.csv.*已读取/ }).click()
  await page.getByRole('cell', { name: 'hello,world' }).waitFor()
  console.log('P2 accepted: read, deny, reconnect, reload, approve, preview, cancel, restart')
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
