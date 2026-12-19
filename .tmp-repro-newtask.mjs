import { _electron as electron } from 'playwright'
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'

const desktop = resolve('desktop')
const requireDesktop = createRequire(join(desktop, 'package.json'))
const profile = process.env.REPRO_PROFILE || join(process.env.TEMP, 'vythra-repro-profile')
const env = { ...process.env, NODE_ENV: 'production', LOBSTERAI_DEV_USER_DATA_DIR: profile, VYTHRA_TEST_PROFILE: '1' }
delete env.ELECTRON_RUN_AS_NODE
delete env.VYTHRA_CLOUD_LOGIN
delete env.ELECTRON_START_URL

const app = await electron.launch({
  executablePath: requireDesktop('electron'),
  args: [desktop, '--user-data-dir=' + profile, '--lang=zh-CN', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  env, cwd: desktop, timeout: 90000,
})
const consoleLines = []
app.on('window', w => {
  w.on('pageerror', e => console.log('[pageerror]', e.message))
  w.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') consoleLines.push(m.type() + ': ' + m.text()) })
})
let page
for (let i = 0; i < 180 && !page; i++) {
  page = app.windows().find(w => w.url().includes('/dist/index.html'))
  if (!page) await new Promise(r => setTimeout(r, 500))
}
if (!page) throw new Error('no window; urls=' + app.windows().map(w => w.url()).join(','))
page.on('console', m => consoleLines.push(m.type() + ': ' + m.text()))
await page.waitForFunction(() => window.electron?.cowork && document.body.innerText.length > 30, null, { timeout: 60000 })
await page.waitForTimeout(4000)
console.log('url:', page.url())
const bodyText = await page.locator('body').innerText()
console.log('BODY_START', JSON.stringify(bodyText.slice(0, 1200)), 'BODY_END')
console.log('model setup count', await page.getByTestId('model-setup').count())
const btn = page.locator('[data-onboarding-target="new-task"]')
console.log('new-task count', await btn.count())
if (await btn.count()) {
  const box = await btn.boundingBox()
  console.log('box', box)
  const info = await btn.evaluate(el => {
    const r = el.getBoundingClientRect()
    const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    const style = getComputedStyle(el)
    return {
      tag: el.tagName, cls: el.className,
      pointerEvents: style.pointerEvents, display: style.display, visibility: style.visibility,
      atTag: at?.tagName, atCls: at?.className, atText: at?.textContent?.slice(0, 80),
      contains: at ? el.contains(at) : null,
      innerText: el.innerText,
      outerHtml: el.outerHTML.slice(0, 800),
    }
  })
  console.log('btn info', JSON.stringify(info, null, 2))
  await page.screenshot({ path: join(process.env.TEMP, 'repro-before.png') })
  await btn.click()
  await page.waitForTimeout(1000)
  console.log('after click body', JSON.stringify((await page.locator('body').innerText()).slice(0, 600)))
  console.log('active element', await page.evaluate(() => ({ tag: document.activeElement?.tagName, cls: document.activeElement?.className, text: document.activeElement?.textContent?.slice(0, 60), value: document.activeElement?.value?.slice?.(0, 100), target: document.activeElement?.getAttribute?.('data-onboarding-target') })))
  await page.screenshot({ path: join(process.env.TEMP, 'repro-after.png') })
}
console.log('CONSOLE lines:', consoleLines.slice(-60).join('\n'))
await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
await app.close().catch(() => {})
