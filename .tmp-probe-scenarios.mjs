import { _electron as electron } from 'playwright'
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'

const desktop = resolve('desktop')
const requireDesktop = createRequire(join(desktop, 'package.json'))
const profile = process.env.REPRO_PROFILE || join(process.env.TEMP, 'vythra-repro2')
const env = { ...process.env, NODE_ENV: 'production', LOBSTERAI_DEV_USER_DATA_DIR: profile, VYTHRA_TEST_PROFILE: '1' }
delete env.ELECTRON_RUN_AS_NODE
delete env.VYTHRA_CLOUD_LOGIN
delete env.ELECTRON_START_URL

const app = await electron.launch({
  executablePath: requireDesktop('electron'),
  args: [desktop, '--user-data-dir=' + profile, '--lang=zh-CN', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  env, cwd: desktop, timeout: 90000,
})
const errors = []
app.on('window', w => w.on('pageerror', e => errors.push(e.message)))
let page
for (let i = 0; i < 180 && !page; i++) {
  page = app.windows().find(w => w.url().includes('/dist/index.html'))
  if (!page) await new Promise(r => setTimeout(r, 500))
}
if (!page) throw new Error('no window')
page.on('pageerror', e => errors.push(e.message))
await page.waitForFunction(() => window.electron?.cowork && document.body.innerText.length > 30, null, { timeout: 60000 })
await page.waitForTimeout(3000)

const state = () => page.evaluate(() => ({
  head: document.body.innerText.slice(0, 120).replaceAll('\n', ' | '),
  active: document.activeElement ? (document.activeElement.tagName + ' ' + (document.activeElement.getAttribute('data-onboarding-target') || '') + ' ' + (document.activeElement.className || '').slice(0, 40)) : null,
  newTaskCur: document.querySelector('[data-onboarding-target="new-task"]')?.getAttribute('aria-current'),
  hasHome: document.body.innerText.includes('超越思维之界'),
  hasSessionDetail: !!document.querySelector('[data-skin-cowork="true"] .cowork-chat-scroll, [data-skin-cowork="true"] [class*="chat-scroll"]'),
  draft: document.querySelector('[data-onboarding-target="home-prompt-textarea"]')?.value ?? null,
}))
console.log('start', await state())

const newTask = page.locator('[data-onboarding-target="new-task"]')

// Scenario A: open scheduled tasks, then new task via pointer click
await page.getByRole('button', { name: '定时任务' }).click()
await page.waitForTimeout(800)
console.log('after 定时任务:', await state())
await page.locator('[data-onboarding-target="new-task"]').click()
await page.waitForTimeout(800)
console.log('after new task from scheduled:', await state())

// Scenario B: open a session, then new task via pointer click
const session = page.locator('[role="treeitem"]').first()
await session.click()
await page.waitForTimeout(2000)
console.log('after open session:', await state())
await page.locator('[data-onboarding-target="new-task"]').click()
await page.waitForTimeout(800)
console.log('after new task from session:', await state())

// Scenario C: expand showcase category then new task
await page.getByRole('button', { name: '数据分析' }).click()
await page.waitForTimeout(500)
console.log('after category:', await state())
await page.locator('[data-onboarding-target="new-task"]').click()
await page.waitForTimeout(800)
console.log('after new task from category:', await state())

// Scenario D: type a draft and click new task twice
await page.locator('[data-onboarding-target="home-prompt-textarea"]').fill('draft-abc')
console.log('after typing:', await state())
await page.locator('[data-onboarding-target="new-task"]').click()
await page.waitForTimeout(500)
console.log('after new task w draft:', await state())
await page.locator('[data-onboarding-target="new-task"]').click()
await page.waitForTimeout(500)
console.log('after new task again:', await state())

// Scenario E: via agents - switch to 主 Agent via agent tree row
await page.locator('[role="treeitem"]').filter({ hasText: '主 Agent' }).first().click().catch(async () => {
  await page.getByRole('button', { name: /主 Agent/ }).first().click()
})
await page.waitForTimeout(800)
console.log('after click main agent:', await state())
await page.locator('[data-onboarding-target="new-task"]').click()
await page.waitForTimeout(500)
console.log('after new task again2:', await state())

console.log('errors:', errors)
await page.screenshot({ path: join(process.env.TEMP, 'scenario-final.png'), scale: 'css' })
await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
await app.close().catch(() => {})
