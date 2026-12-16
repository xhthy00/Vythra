import { markdown } from '../../common/organize'
import { writeFile } from 'node:fs/promises'
import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import type { Extensions } from '../extensions'
import { extensionRequest } from '../../shared/extensions'
import { channels } from '../../shared/cowork'
import { schema } from '../../shared/cowork/validation'
import type { Runtime } from '../libs/agentEngine/runtime'

export function registerCowork(
  win: BrowserWindow,
  runtime: Runtime,
  url: string,
  manage?: (raw: unknown) => Promise<unknown>,
  extensions?: Extensions,
) {
  const granted = new Set<string>()
  ipcMain.handle(channels.extensions, async (event, data) => {
    check(event)
    if (!extensions) return null
    const req = extensionRequest.parse(data)
    if (
      req.workspace &&
      !granted.has(req.workspace) &&
      !runtime.snapshot().some((s) => s.agentId === req.agent && s.workspace === req.workspace)
    )
      throw Error('请重新选择工作区')
    if (req.action.type === 'import') {
      const picked = await dialog.showOpenDialog(win, {
        properties: ['openFile'],
        filters: [{ name: 'SKILL.md', extensions: ['md'] }],
      })
      return extensions.manage(req, picked.filePaths[0])
    }
    return extensions.manage(req)
  })
  ipcMain.handle(channels.models, (event, data) => {
    check(event)
    return manage ? manage(data) : { models: [], active: '', installed: false, demo: true }
  })
  function check(event: IpcMainInvokeEvent) {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      event.senderFrame.url !== url
    )
      throw Error('无效的窗口来源')
  }
  ipcMain.handle(channels.command, async (event, data) => {
    check(event)
    const cmd = schema.parse(data)
    if (cmd.type === 'organize' && cmd.action === 'export') {
      const s = runtime.snapshot().find((s) => s.id === cmd.sessionId)
      if (!s) throw Error('会话不存在')
      const body = markdown(s)
      const { filePath } = await dialog.showSaveDialog(win, {
        defaultPath: 'Vythra-' + s.id.slice(0, 8) + '.md',
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      })
      if (filePath) {
        if (!filePath.toLowerCase().endsWith('.md')) throw Error('请选择 .md 文件')
        await writeFile(filePath, body, 'utf8')
      }
      return
    }
    if (
      cmd.type === 'send' &&
      cmd.workspace &&
      !granted.has(cmd.workspace) &&
      !runtime.snapshot().some((s) => s.id === cmd.sessionId && s.workspace === cmd.workspace)
    )
      throw Error('请重新选择工作区')
    return runtime.execute(cmd)
  })
  ipcMain.handle(channels.snapshot, (event) => {
    check(event)
    return runtime.snapshot()
  })
  ipcMain.handle(channels.workspace, async (event) => {
    check(event)
    const { filePaths } = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
    if (filePaths[0]) granted.add(filePaths[0])
    return filePaths[0] ?? null
  })
  const unsubscribe = runtime.subscribe((session) => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed() && win.webContents.getURL() === url)
      win.webContents.send(channels.update, session)
  })
  win.once('closed', () => {
    unsubscribe()
    for (const channel of [
      channels.command,
      channels.snapshot,
      channels.workspace,
      channels.models,
      channels.extensions,
    ])
      ipcMain.removeHandler(channel)
  })
}
