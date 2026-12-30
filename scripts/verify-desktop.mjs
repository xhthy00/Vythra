import { _electron as electron } from 'playwright'
import { strict as assert } from 'node:assert'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve,join } from 'node:path'
import { createRequire } from 'node:module'

const desktop = resolve('desktop')
const requireDesktop = createRequire(join(desktop,'package.json'))
const profile = await mkdtemp(join(tmpdir(),'vythra-full-'))
const env={...process.env, NODE_ENV:'production',LOBSTERAI_DEV_USER_DATA_DIR:profile,VYTHRA_TEST_PROFILE:'1'}
delete env.ELECTRON_RUN_AS_NODE
delete env.VYTHRA_CLOUD_LOGIN
delete env.ELECTRON_START_URL
await mkdir('test-results',{recursive:true})
const launch=()=>electron.launch({executablePath:requireDesktop('electron'),args:[desktop,'--user-data-dir='+profile,'--lang=zh-CN','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],env,cwd:desktop,timeout:90000})
const errors=[]
let app=await launch()
app.on('window',win=>win.on('pageerror',e=>errors.push(e.message)))
let page, turn
try{
  const info=await app.evaluate(({app})=>({name:app.getName(),data:app.getPath('userData')}))
  console.log(info)
  assert.equal(info.data,profile)
  assert.equal(info.name,'Vythra Desktop')
  for(let i=0;i<180&&!page;i++){
    page=app.windows().find(w=>w.url().includes('/dist/index.html'))
    if(!page)await new Promise(r=>setTimeout(r,500))
  }
  assert(page,'Missing main window')
  await page.waitForFunction(()=>window.electron?.cowork && document.body.innerText.length>30,null,{timeout:60000})
  await page.waitForTimeout(3000)
  console.log((await page.locator('body').innerText()).slice(0,360))
  const capture = name => page.screenshot({path:'test-results/vythra-'+name+'.png',scale:'css'})
  const setup = page.getByTestId('model-setup')
  const keyInput = page.getByPlaceholder('输入你的 API Key')
  await setup.waitFor()
  await keyInput.waitFor()
  await capture('models')
  assert.equal(await page.getByText('新建任务',{exact:true}).count(),0)
  await page.keyboard.press('Escape')
  await keyInput.waitFor({state:'hidden'})
  await capture('setup')
  await setup.getByRole('button',{name:'添加模型'}).click()
  await keyInput.waitFor()
  const { verifyTurn } = await import('./verify-turn.mjs')
  const cwd = join(profile,'project')
  await mkdir(cwd,{recursive:true})
  turn = await verifyTurn(page,cwd)
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  await app.close().catch(()=>{})
  app=await launch()
  app.on('window',win=>win.on('pageerror',e=>errors.push(e.message)))
  page=undefined
  for(let i=0;i<180&&!page;i++){
    page=app.windows().find(w=>w.url().includes('/dist/index.html'))
    if(!page)await new Promise(r=>setTimeout(r,500))
  }
  assert(page,'Missing main window after restart')
  await page.getByText('新建任务',{exact:true}).first().waitFor({timeout:60000})
  await page.getByText('DeepSeek V4 Flash',{exact:true}).first().waitFor()
  assert.equal(await page.getByTestId('model-setup').count(),0)
  assert.equal(await page.getByPlaceholder('输入你的 API Key').count(),0)
  const titleLogo = page.locator('[data-skin-app-titlebar] img:visible')
  await titleLogo.first().waitFor()
  assert.equal(await titleLogo.count(),1)
  assert.match(await titleLogo.getAttribute('src'), /pc-compact-on-(light|dark)\.svg$/)
  assert(await titleLogo.evaluate(el => el.complete && el.naturalWidth > 0))
  assert.doesNotMatch(await page.locator('body').innerText(), /LobsterAI/i)
  const originalLogo = await titleLogo.getAttribute('src')
  await page.getByRole('heading',{name:'超越思维之界',exact:true}).waitFor()
  assert.equal(await page.getByText('Beyond thought.',{exact:true}).count(),0)
  const checkSlogan = async () => {
    const result = await page.evaluate(async () => {
      const fonts = await document.fonts.load('400 32px "Vythra Slogan"', '超越思维之界')
      const row = document.querySelector('.vythra-slogan')
      const styles = Array.from(row.querySelectorAll('h2'), el => {
        const css = getComputedStyle(el)
        const size = parseFloat(css.fontSize)
        return { weight:css.fontWeight, color:css.color, spacing:parseFloat(css.letterSpacing)/size,
          height:parseFloat(css.lineHeight)/size, size, style:css.fontStyle }
      })
      const aligned = () => {
        const [logo,zh,mark] = [...row.children].map(el=>el.getBoundingClientRect())
        return row.scrollWidth<=row.clientWidth && logo.right<=zh.left && zh.right<=mark.left && mark.bottom<zh.bottom && mark.width>0
          && Math.abs(zh.top+zh.height/2-logo.top-logo.height/2)<1
      }
      const normal = aligned()
      row.parentElement.style.width='340px'
      const narrow = aligned()
      row.parentElement.style.removeProperty('width')
      return { loaded:fonts.some(f=>f.status==='loaded'), normal,narrow,
        dark:document.documentElement.classList.contains('dark'), styles }
    })
    console.log('Slogan',result)
    assert(result.loaded && result.normal && result.narrow)
    const [zh] = result.styles
    assert.equal(zh.weight,'400')
    assert.equal(zh.color,result.dark?'rgb(255, 255, 255)':'rgb(0, 0, 0)')
    const wordmark = page.locator('.vythra-wordmark img:visible')
    assert.equal(await wordmark.count(),1)
    assert.equal(await wordmark.getAttribute('src'),result.dark?'wordmark-on-dark.svg':'wordmark-on-light.svg')
    assert(await wordmark.evaluate(img=>img.complete && img.naturalWidth>0))
    assert(Math.abs(zh.spacing-.27)<.001 && Math.abs(zh.height-1.5)<.001)
  }
  await checkSlogan()
  const shortcut = page.locator('[data-home-category-card="data-analysis"]')
  const editor = page.locator('[data-onboarding-target="home-prompt-textarea"]')
  assert.equal(await page.locator('[data-home-category-card]').count(),5)
  assert((await shortcut.boundingBox()).y > (await editor.boundingBox()).y)
  await capture('desktop')
  const motion = page.locator('canvas[data-home-motion]')
  await motion.waitFor()
  const home = motion.locator('..')
  const blank = {position:{x:30,y:40}}
  const hasInk = () => motion.evaluate(canvas => {
    if (!canvas.width || !canvas.height) return false
    const {data} = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
    return new Uint32Array(data.buffer).some(pixel => pixel !== 0)
  })
  await editor.click()
  assert.equal(await motion.evaluate(canvas => canvas.width),0)
  await page.emulateMedia({reducedMotion:'no-preference'})
  const beforeMotion = await editor.boundingBox()
  await home.click(blank)
  await page.waitForFunction(() => document.querySelector('canvas[data-home-motion]')?.width > 0)
  await page.waitForTimeout(2300)
  assert(await hasInk(),'No dots rendered on the new-session page')
  assert.deepEqual(await editor.boundingBox(),beforeMotion)
  await capture('home-dots')
  await page.waitForTimeout(3600)
  assert.equal(await hasInk(),false)
  await home.click(blank)
  await page.waitForTimeout(2300)
  assert(await hasInk(),'No code rendered on second playback')
  await capture('home-code')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.waitForTimeout(150)
  assert.equal(await hasInk(),false)
  await page.emulateMedia({reducedMotion:null})
  const hub = page.locator('[data-skin-quick-actions]')
  await hub.evaluate(el=>{el.style.maxWidth='365px';el.style.marginInline='auto'})
  assert(await hub.evaluate(el=>el.scrollWidth<=el.clientWidth && el.lastElementChild.offsetTop>el.firstElementChild.offsetTop))
  await hub.evaluate(el=>{el.style.removeProperty('max-width');el.style.removeProperty('margin-inline')})
  await editor.fill('保留这份草稿')
  await shortcut.click()
  await page.locator('[data-home-showcase-gallery="data-analysis"]').waitFor()
  assert.equal(await motion.count(),0)
  await page.waitForTimeout(400)
  await capture('analysis')
  await shortcut.click()
  await page.locator('[data-home-showcase-hub="overview"]').waitFor()
  assert.equal(await editor.inputValue(),'保留这份草稿')
  await editor.fill('')
  const priorTheme = await page.evaluate(()=>{
    const root = document.documentElement
    const previous = {theme:root.dataset.theme,classes:root.className}
    const dark = !root.classList.contains('dark')
    root.dataset.theme = dark ? 'classic-dark' : 'classic-light'
    root.classList.toggle('dark',dark)
    root.classList.toggle('light',!dark)
    return previous
  })
  await page.waitForTimeout(400)
  assert.notEqual(await titleLogo.getAttribute('src'), originalLogo)
  assert(await titleLogo.evaluate(el => el.complete && el.naturalWidth > 0))
  await checkSlogan()
  await capture('alternate-theme')
  await page.evaluate(({theme,classes})=>{
    document.documentElement.className=classes
    if(theme) document.documentElement.dataset.theme=theme
    else delete document.documentElement.dataset.theme
  },priorTheme)
  await page.getByText('DeepSeek V4 Flash',{exact:true}).first().click()
  await page.getByRole('button',{name:/^模型\s*DeepSeek V4 Flash$/}).click()
  await page.getByText('DeepSeek V4 Pro',{exact:true}).first().waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(),/套餐模型|每日积分礼|立即订阅|新用户专享|订阅优先/)
  await page.waitForTimeout(350)
  await capture('model-list')
  await page.keyboard.press('Escape')
  const checks=await page.evaluate(async()=>{
    const api=window.electron
    const result={}
    for(const [name,read] of Object.entries({
      agents:()=>api.agents.list(),skills:()=>api.skills.list(),mcp:()=>api.mcp.list(),
      sessions:()=>api.cowork.listSessions(),library:()=>api.library.listLocal(),
      scheduled:()=>api.scheduledTasks.list(),enterprise:()=>api.enterprise.getConfig()
    })){
      const value=await read()
      if(!value||value.success===false)throw Error(name+' IPC failed')
      result[name]=Array.isArray(value)?value.length:Object.keys(value)
      if(name==='enterprise'&&value.config?.ui?.login!=='hide')throw Error('Missing local profile')
    }
    if(!api.im||!api.artifact.office||typeof api.cowork.startSession!=='function')throw Error('Incomplete bridge')
    return result
  })
  console.log(checks)
  assert(checks.agents>0)
  assert.equal(await page.locator('[data-testid="forced-login-welcome"]').count(),0)
  page.setDefaultTimeout(10000)
  for (const [label,name] of [['定时任务','tasks'],['套件·技能·连接器','skills'],['我的文件','library'],['新建任务','home']]) {
    const before = await page.locator('body').innerText()
    await page.getByText(label,{exact:true}).first().click()
    await page.waitForFunction(previous => document.body.innerText !== previous,before)
    await page.waitForTimeout(650)
    console.log(name,(await page.locator('body').innerText()).slice(70,180))
    await capture(name)
  }
  assert.deepEqual(errors,[])
}catch(e){
  console.error(errors)
  for(const w of app.windows())console.log(w.url().split('?')[0],(await w.locator('body').innerText({timeout:1500}).catch(()=>'' )).slice(0,240))
  throw e
}finally{
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
}


await app.close().catch(()=>{})
const {DatabaseSync} = await import('node:sqlite')
const db = new DatabaseSync(join(profile,'lobsterai.sqlite'),{readOnly:true})
try {
  const messages = db.prepare('SELECT type,content FROM cowork_messages WHERE session_id=? ORDER BY sequence').all(turn.id)
  assert(messages.some(m=>m.type==='user' && m.content.includes('Say hello.')))
  assert(messages.some(m=>m.type==='assistant' && m.content.includes(turn.marker)))
  console.log('Persisted user and assistant messages verified in SQLite')
} finally {
  db.close()
}
