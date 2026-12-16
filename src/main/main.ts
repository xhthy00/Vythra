import { app, BrowserWindow, safeStorage } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { registerCowork } from './ipcHandlers/cowork'
import { DemoRuntime } from '../common/demo'

import { SqliteStore } from './sqliteStore'
import { Extensions } from './extensions'
import { Providers, type Vault } from './providers'
import { DshRuntimeAdapter } from './libs/agentEngine/dshRuntimeAdapter'
import { checkLayout } from './libs/dsh/runtimeLayout'
import type { Runtime } from './libs/agentEngine/runtime'

app.setName('Vythra')
let extensions: Extensions | undefined
let runtime: Runtime
let manage: ((raw: unknown) => Promise<unknown>) | undefined
function initialize() {
  if (!app.isPackaged && process.env.VYTHRA_DEMO === '1') {
    runtime = new DemoRuntime()
    return
  }
  const data = app.getPath('userData')
  const root = app.isPackaged
    ? join(process.resourcesPath, 'dsh-runtime')
    : join(app.getAppPath(), 'vendor/dsh-runtime/current')
  const db = new SqliteStore(join(data, 'vythra.sqlite'))
  const vault: Vault = {
    seal(key) {
      if (
        !safeStorage.isEncryptionAvailable() ||
        (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
      )
        throw Error('系统密钥保护不可用')
      return safeStorage.encryptString(key)
    },
    open(data) {
      return safeStorage.decryptString(data)
    },
  }
  extensions = new Extensions(
    db,
    vault,
    data,
    join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'SKILLs'),
  )
  const providers = new Providers(db, vault, () => checkLayout(root).length === 0)
  const adapter = new DshRuntimeAdapter(db, providers, root, data, extensions)
  runtime = adapter
  manage = (raw) => providers.manage(raw, (id) => adapter.reset(id))
}
function createWindow() {
  const dev = !app.isPackaged && process.env.VYTHRA_DEV === '1'
  const url = dev ? 'http://127.0.0.1:5175/' : pathToFileURL(join(__dirname, '../dist/index.html')).href
  const win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 720,
    minHeight: 540,
    title: 'Vythra',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, target) => {
    if (target !== url) event.preventDefault()
  })
  registerCowork(win, runtime, url, manage, extensions)
  win.once('ready-to-show', () => win.show())
  void win.loadURL(url)
}
if (!app.requestSingleInstanceLock()) app.quit()
else
  app.whenReady().then(() => {
    initialize()
    createWindow()
    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) createWindow()
    })
  })
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
app.on('before-quit', () => runtime?.dispose())
