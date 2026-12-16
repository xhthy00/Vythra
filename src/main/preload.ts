import { contextBridge, ipcRenderer } from 'electron'
import { channels, type Connection, type Session } from '../shared/cowork'

const api: Connection = {
  extensions: (req) => ipcRenderer.invoke(channels.extensions, req),
  models: (action) => ipcRenderer.invoke(channels.models, action),
  command: (command) => ipcRenderer.invoke(channels.command, command),
  snapshot: () => ipcRenderer.invoke(channels.snapshot),
  pickWorkspace: () => ipcRenderer.invoke(channels.workspace),
  subscribe(listener) {
    const handler = (_: unknown, session: Session) => listener(session)
    ipcRenderer.on(channels.update, handler)
    return () => ipcRenderer.removeListener(channels.update, handler)
  },
}
contextBridge.exposeInMainWorld('vythra', api)
