// Windows interactive test. No model, external application, or real keyboard/mouse input.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const {
  DshHostManager,
  resolveBundledDshPaths,
} = require('../dist-electron/main/libs/dsh/dshHostManager.js');
const { registerAppCast } = require('../dist-electron/main/libs/dsh/appCast.js');
const root = path.resolve(__dirname, '..');
const temp = process.argv[2];
assert(
  path.dirname(temp) === os.tmpdir() &&
    path.basename(temp).startsWith('vythra-app-cast-') &&
    !fs.readdirSync(temp).length,
);
app.setPath('userData', temp);
process.on('uncaughtException', e => {
  console.error(e);
  app.exit(1);
});
setTimeout(() => {
  console.error('Test timeout');
  app.exit(1);
}, 70000).unref();
const layout = resolveBundledDshPaths({ isPackaged: false, appRootDir: root });
const bundle = path.join(temp, 'host');
fs.cpSync(layout.hostBundleDir, bundle, { recursive: true });
const skillsDir = path.join(temp, 'skills');
fs.mkdirSync(skillsDir);
const host = new DshHostManager({
  ...layout,
  hostBundleDir: bundle,
  userDataDir: temp,
  skillsDir,
  instanceId: 'cast-test',
  executablePath: process.execPath,
});
host.on('log', ({ line, text }) => {
  if (/cast|texture|forward|error|fixture/i.test(line || text))
    console.log((line || text).slice(0, 380));
});
async function run() {
  await app.whenReady();
  const source = new BrowserWindow({
    width: 520,
    height: 340,
    frame: false,
    webPreferences: { backgroundThrottling: false },
    backgroundColor: '#008855',
    x: 20,
    y: 40,
  });
  await source.loadURL(
    'data:text/html,<body style="background:rgb(0,136,85)">Vythra App Cast test source</body>',
  );
  await source.webContents.executeJavaScript(
    'setInterval(()=>{document.body.textContent=String(Date.now())},70);void 0',
  );
  const hwnd = source.getNativeWindowHandle().readBigUInt64LE().toString();
  // Drive only the isolated copy. Bypass model turn admission, retaining the
  // real Host viewer, window resolution, capture helper and animator.
  const plugin = path.join(bundle, 'plugins/app-cast.mjs');
  fs.writeFileSync(
    plugin,
    fs.readFileSync(plugin, 'utf8').replace(
      '  host.apply(ctx)',
      `
  host.apply(ctx)
  ctx.inject(['appCast'],scope=>{
    const cast=scope.appCast
    console.log('fixture: App Cast mounted')
    let busy=false, step=0
    const timer=setInterval(async()=>{
      const viewer=[...cast.viewers][0]
      if(!viewer||busy||cast.isDismissed(viewer.sessionId,'${hwnd}')) return
      busy=true
      try {
        const windowId='${hwnd}'
        await cast.admit(viewer,{windowId,appName:'Vythra fixture',finished:new Promise(()=>{})})
        await scope.parallel('cua/operation-prepare',{sessionId:viewer.sessionId,method:'click',windowId,
          input:{type:'pointer',x:++step%2 ? 140 : 280,y:110,gesture:step%2 ? {kind:'click',count:1,holdMs:80} : {kind:'drag',toX:320,toY:180,durationMs:350}}})
      }catch(e){ console.warn('fixture: '+e.message) }
      finally {busy=false}
    },1200)
    scope.effect(()=>()=>clearInterval(timer))
  })`,
    ),
  );
  const win = new BrowserWindow({
    width: 900,
    height: 640,
    x: 300,
    y: 55,
    webPreferences: {
      backgroundThrottling: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(
        root,
        process.env.CAST_PRODUCTION
          ? 'dist-electron/preload.js'
          : 'dist-electron/appCastPreload.js',
      ),
    },
  });
  let sid;
  const cast = registerAppCast(
    () => win,
    id => (id === 'local' ? sid : null),
  );
  cast.bind(host, layout.runtimeDir);
  const wc = win.webContents;
  wc.on('render-process-gone', (_, event) => {
    console.error('Preview renderer lost', event);
    cast.reset();
    void finish(1);
  });
  wc.on('preload-error', (_, file, err) => console.error(file, err));
  wc.on('console-message', details => console.log('preview:', details.message.slice(0, 270)));
  const execute = code => wc.executeJavaScript(code);
  await win.loadURL('data:text/html,<body>Vythra App Cast regression</body>');
  console.log('starting host');
  await host.start();
  console.log('host ready');
  const client = host.getClient();
  await execute("window.vythraCast.watch('local')");
  await delay(120);
  assert.equal(await execute("!!document.querySelector('#vythra-app-cast')"), false);
  sid = (await client.createSession({ cwd: temp })).sessionId;
  await client.callOps('setComputerUseEnabled', { enabled: true });
  for (let i = 0; i < 30; i++) {
    if ((await client.callOps('getComputerUseState')).applied) break;
    await delay(500);
  }
  console.log('CUA enabled, GPU:', app.getGPUFeatureStatus().gpu_compositing);
  cast.turnStarted('local');
  wc.debugger.attach('1.3');
  const inspect = async code => {
    const doc = await wc.debugger.sendCommand('DOM.getDocument', { depth: -1, pierce: true });
    const el = doc.root.children
      .find(n => n.nodeName === 'HTML')
      .children.find(n => n.nodeName === 'BODY')
      .children.find(n => n.attributes?.includes('vythra-app-cast'));
    if (!el?.shadowRoots) return null;
    const { object } = await wc.debugger.sendCommand('DOM.resolveNode', {
      nodeId: el.shadowRoots[0].nodeId,
    });
    const { result, exceptionDetails } = await wc.debugger.sendCommand('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: 'function(){' + code + '}',
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
    return result.value;
  };
  await delay(5500);
  let status;
  for (let i = 0; i < 40; i++) {
    await delay(500);
    status = await inspect(`const v=this.querySelector('canvas'),p=this.querySelector('section')
      return {visibility:document.visibilityState,width:v?.width,pixel:v&&[...v.getContext('2d').getImageData(130,130,1,1).data],
        text:p?.innerText,pointer:!!this.querySelector('[data-static], [style*="--travel"]')}`);
    if (i % 6 === 0) console.log('preview state', status);
    if (status?.pixel?.[1] === 136 && status.pointer) break;
  }
  console.log(status);
  assert(status?.pixel?.[1] === 136, 'Expected green source');
  await source.webContents.executeJavaScript("document.body.style.background='rgb(175,51,40)'");
  await delay(1100);
  assert.equal(
    await inspect(
      "return this.querySelector('canvas')?.getContext('2d').getImageData(130,130,1,1).data[1]",
    ),
    51,
  );
  assert(status.pointer, 'Expected a virtual pointer from CUA');
  let trail;
  for(let i=0;i<24 && !trail;i++){
    trail=await inspect("const line=this.querySelector('svg line');return line && getComputedStyle(line).stroke");
    if(!trail) await delay(150);
  }
  assert(trail && trail!=='none', 'Expected a visible CUA drag trajectory');
  const rect = () =>
    inspect('return this.querySelector("section").getBoundingClientRect().toJSON()');
  const drag = async (x, y, dx, dy) => {
    const send = (type, x, y) =>
      wc.sendInputEvent({
        type,
        x: Math.round(x),
        y: Math.round(y),
        button: 'left',
        clickCount: 1,
      });
    send('mouseDown', x, y);
    send('mouseMove', x + dx, y + dy);
    send('mouseUp', x + dx, y + dy);
    await delay(400);
  };
  const initial = await rect();
  await drag(initial.x + 80, initial.y + 80, initial.x > 200 ? -72 : 72, 0);
  const moved = await rect();
  assert(Math.abs(moved.x - initial.x) > 40, 'drag');
  await drag(moved.right - 3, moved.bottom - 3, -70, -45);
  const resized = await rect();
  assert(resized.width < moved.width - 20, 'resize');
  assert(Math.abs(resized.width / resized.height - initial.width / initial.height) < 0.02, 'ratio');
  await delay(1200);
  assert.equal(
    await inspect(
      "return this.querySelector('canvas')?.getContext('2d').getImageData(100,100,1,1).data[1]",
    ),
    51,
  );
  await execute("window.vythraCast.watch('other')");
  await delay(300);
  assert.equal(await execute("!!document.querySelector('#vythra-app-cast')"), false);
  await execute("window.vythraCast.watch('local')");
  for (let i = 0; i < 30 && !(await inspect("return !!this.querySelector('canvas')")); i++)
    await delay(250);
  assert(await inspect("return !!this.querySelector('canvas')"), 'preview did not resume');
  await inspect("this.querySelector('button').click()");
  await delay(1600);
  assert.equal(
    await inspect("return !!this.querySelector('section')"),
    false,
    'dismissed preview returned',
  );
  cast.reset();
  console.log('PASS native preview, pointer, move, resize, session isolation, resume, dismiss');
}
run().then(
  () => finish(0),
  e => {
    console.error(e);
    return finish(1);
  },
);
async function finish(status) {
  try {
    await host.stop();
  } finally {
    for (const win of BrowserWindow.getAllWindows()) win.destroy();
    app.exit(status);
  }
}
