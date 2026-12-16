import { connection } from './connection'
import { receive, store } from '../store'
import type { Command, ModelAction } from '../../shared/cowork'

function report(error: unknown) {
  store.setState({ error: error instanceof Error ? error.message : '操作失败' })
}
export async function manage(cmd: ModelAction) {
  if (!connection.models) throw Error('请使用桌面应用')
  const prefs = await connection.models(cmd)
  store.setState({ prefs })
  return prefs.models
}
export function connect() {
  void connection
    .extensions?.({ agent: 'default', workspace: '', action: { type: 'list' } })
    .then((panel) => {
      if (panel) store.setState({ agents: panel.agents })
    })
    .catch(report)
  if (connection.models) void manage({ type: 'list' }).catch(report)
  // Each event contains a full versioned snapshot, so late initial data is safe.
  const unsubscribe = connection.subscribe(receive)
  connection
    .snapshot()
    .then((sessions) => sessions.forEach(receive))
    .catch(report)
  return unsubscribe
}
export async function dispatch(command: Command) {
  store.setState({ error: '' })
  try {
    await connection.command(command)
    if (command.type === 'send' && command.sessionId === store.getState().current)
      store.setState({ singleSkill: undefined })
    const { drafts } = store.getState()
    if (command.type === 'send' && drafts[command.sessionId] === command.prompt) {
      store.setState({ drafts: { ...drafts, [command.sessionId]: '' } })
    }
  } catch (error) {
    report(error)
  }
}
export async function pickWorkspace() {
  try {
    const workspace = await connection.pickWorkspace()
    if (workspace) store.setState({ workspace })
  } catch (error) {
    report(error)
  }
}
