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
if (!page) throw new Error('no window')
await page.waitForFunction(() => window.electron?.cowork && document.body.innerText.length > 30, null, { timeout: 60000 })
await page.waitForTimeout(3000)

const result = await page.evaluate(() => {
  const button = document.querySelector('[data-onboarding-target="new-task"]')
  const chain = []
  let node = button
  while (node && node !== document.documentElement) {
    const cs = getComputedStyle(node)
    chain.push({
      tag: node.tagName, cls: (node.className || '').toString().slice(0, 120),
      appRegion: cs.webkitAppRegion || cs.getPropertyValue('-webkit-app-region') || cs.appRegion,
      pointerEvents: cs.pointerEvents,
      position: cs.position, zIndex: cs.zIndex,
    })
    node = node.parentElement
  }
  const dragEls = []
  for (const el of document.querySelectorAll('*')) {
    const cs = getComputedStyle(el)
    const region = cs.webkitAppRegion || cs.getPropertyValue('-webkit-app-region') || cs.appRegion
    if (region && region !== 'none') {
      const r = el.getBoundingClientRect()
      dragEls.push({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 100), region, rect: [r.x, r.y, r.width, r.height] })
    }
  }
  const r = button.getBoundingClientRect()
  const dragOverlap = dragEls.filter(d => {
    const [x, y, w, h] = d.rect
    return x < r.x + r.width && x + w > r.x && y < r.y + r.height && y + h > r.y
  })
  // enumerate elements at multiple points inside the button
  const points = [[r.x + 10, r.y + 10], [r.x + r.width / 2, r.y + r.height / 2], [r.x + r.width - 10, r.y + r.height - 10], [r.x + 40, r.y + 20]]
  const hits = points.map(([x, y]) => {
    const el = document.elementFromPoint(x, y)
    return { x, y, tag: el?.tagName, cls: (el?.className || '').toString().slice(0, 80), text: el?.textContent?.slice(0, 30) }
  })
  return { innerWidth, innerHeight, dpr: devicePixelRatio, buttonRect: [r.x, r.y, r.width, r.height], chain, dragEls: dragEls.slice(0, 30), dragCount: dragEls.length, dragOverlap, hits }
})
console.log(JSON.stringify(result, null, 2))
await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
await app.close().catch(() => {})
