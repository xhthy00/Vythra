import { _electron as electron } from 'playwright'
import { strict as assert } from 'node:assert'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const profile = await mkdtemp(join(tmpdir(), 'vythra-test-'))
const env = { ...process.env, VYTHRA_DEMO: '1' }
delete env.ELECTRON_RUN_AS_NODE
const dev = process.argv.includes('--dev')
if (dev) env.VYTHRA_DEV = '1'
else delete env.VYTHRA_DEV
const server = dev ? await (await import('vite')).createServer() : null
await server?.listen()
const app = await electron.launch({ args: ['.', '--user-data-dir=' + profile], env })
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  page.on('console', (message) => {
    if (message.type() === 'error') console.error(message.text())
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const visible = (text) => page.getByText(text, { exact: true }).first().waitFor()
  await visible('今天想完成什么？')
  assert.equal(await page.evaluate(() => typeof window.vythra?.command), 'function')
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  await page.screenshot({ path: 'test-results/welcome.png' })
  await click('文件审批')
  await visible('等待审批')
  await click('查看变更')
  await visible('notes.md')
  await click('关闭详情')
  await click('允许一次')
  await visible('已完成')
  await click('新建会话')
  await click('断线恢复')
  await click('停止')
  await visible('已停止')
  await page.reload()
  await visible('演示文件审批')
  await click('设置')
  await page.locator('select').selectOption('dark')
  await click('关闭设置')
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await page.getByRole('textbox', { name: '任务' }).fill('测试')
  await click('发送')
  await visible('已完成')
  await page.screenshot({ path: 'test-results/dark.png' })
  assert.deepEqual(errors, [])
  console.log('Desktop smoke passed')
} finally {
  await app.close()
  await server?.close()
}
