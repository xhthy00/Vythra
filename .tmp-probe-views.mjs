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
let page
for (let i = 0; i < 180 && !page; i++) {
  page = app.windows().find(w => w.url().includes('/dist/index.html'))
  if (!page) await new Promise(r => setTimeout(r, 500))
}
await page.waitForFunction(() => window.electron?.cowork && document.body.innerText.length > 30, null, { timeout: 60000 })
await page.waitForTimeout(3000)
const state = () => page.evaluate(() => ({
  hasHome: document.body.innerText.includes('超越思维之界'),
  hasSession: !!document.querySelector('[data-skin-cowork="true"] [class*="chat-scroll"], [data-skin-cowork="true"] [data-cowork-message-list], [data-testid="session-detail"]'),
  active: document.activeElement?.getAttribute('data-onboarding-target') || document.activeElement?.tagName,
  snippet: document.body.innerText.slice(200, 500).replaceAll('\n', ' | '),
}))
for (const view of ['专家广场', '我的文件', '套件·技能·连接器', '业务数据']) {
  try {
    const loc = page.getByRole('button', { name: new RegExp('^' + view) }).first()
    console.log('view', view, 'count', await loc.count())
    if (await loc.count() === 0) continue
    await loc.click({ timeout: 5000 })
    await page.waitForTimeout(700)
    console.log(' entered', view, await state())
    await page.locator('[data-onboarding-target="new-task"]').click({ timeout: 5000 })
    await page.waitForTimeout(700)
    console.log(' after new-task from', view, await state())
  } catch (e) { console.log('ERR', view, e.message.split('\n')[0]) }
}
await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
await app.close().catch(() => {})
