import { createStore } from 'zustand/vanilla'
import { produce } from 'immer'
import type { Session, Preferences } from '../../shared/cowork'

interface State {
  agent: string
  agents: import('../../shared/extensions').Agent[]
  singleSkill?: { id: string; name: string }
  extensionTab?: string
  extensions: boolean
  prefs: Preferences
  sessions: Record<string, Session>
  drafts: Record<string, string>
  current: string
  workspace: string
  error: string
  selectedStep?: string
  right: boolean
  left: boolean
  settings: boolean
}
export const store = createStore<State>(() => ({
  agent: 'default',
  agents: [],
  extensions: false,
  prefs: {
    models: [],
    active: '',
    installed: false,
    demo: typeof window === 'undefined' || !('vythra' in window),
  },
  current: crypto.randomUUID(),
  sessions: {},
  drafts: {},
  workspace: '',
  error: '',
  right: false,
  left: true,
  settings: false,
}))

export function receive(session: Session) {
  store.setState(
    produce((s: State) => {
      if ((s.sessions[session.id]?.version ?? -1) < session.version) {
        s.sessions[session.id] = session
        if (session.trashed && session.id === s.current) {
          s.current = crypto.randomUUID()
          s.right = false
          s.workspace = ''
        }
      }
    }),
  )
}
export function select(current: string) {
  store.setState({ current, singleSkill: undefined, selectedStep: undefined, right: false, error: '' })
}
export const create = () => select(crypto.randomUUID())
