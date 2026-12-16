import type { Connection } from '../../shared/cowork'
import { DemoRuntime } from '../../common/demo'

declare global {
  interface Window {
    vythra?: Connection
  }
}

function browserDemo(): Connection {
  if (!import.meta.env.DEV || location.protocol === 'file:') throw Error('Electron preload unavailable')
  const runtime = new DemoRuntime()
  return {
    command: async (cmd) => runtime.execute(cmd),
    snapshot: async () => runtime.snapshot(),
    subscribe: (listener) => runtime.subscribe(listener),
    pickWorkspace: async () => {
      throw Error('请在桌面应用中选择工作区')
    },
  }
}
export const connection = window.vythra ?? browserDemo()
