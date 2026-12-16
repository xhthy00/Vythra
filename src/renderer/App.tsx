import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { AgentPicker, ExtensionPanel } from './components/ExtensionPanel'
import { Slots } from '@vythra/ui-slots'
import { AppFrame } from '@vythra/ui-layout'
import { Sidebar } from '@vythra/ui-sidebar'
import { Chat, Exchange } from '@vythra/ui-chat'
import { Approval } from '@vythra/ui-approval'
import { Details } from '@vythra/ui-artifacts'
import { Settings } from '@vythra/ui-settings'
import { isActive, type Phase } from '../shared/cowork'
import { create, select, store } from './store'
import { connect, dispatch, pickWorkspace, manage } from './services/cowork'
import { applyTheme, currentTheme } from './theme'

const labels: Record<Phase, string> = {
  running: '运行中…',
  approval: '等待审批',
  failed: '请求失败',
  completed: '已完成',
  cancelled: '已停止',
  reconnecting: '正在重新连接…',
}
const slots = new Slots()
slots.register('sidebar', function Navigation() {
  const sessions = useStore(store, (s) => s.sessions)
  const current = useStore(store, (s) => s.current)
  const agent = useStore(store, (s) => s.agent)
  const agents = useStore(store, (s) => s.agents)
  const items = Object.values(sessions)
    .filter((s) => (s.agentId ?? 'default') === agent)
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.updated ?? 0) - (a.updated ?? 0))
    .map((s) => ({
      id: s.id,
      title: s.title || s.turns[0].prompt,
      pinned: s.pinned,
      trashed: s.trashed,
      updated: s.updated,
      matches: (q: string) =>
        [
          s.title,
          s.workspace,
          ...s.turns.flatMap((t) => [t.prompt, t.text, ...(t.steps ?? []).map((step) => step.path)]),
        ].some((v) => v?.toLowerCase().includes(q)),
      files: s.turns
        .flatMap((t) => t.steps ?? [])
        .filter((step) => step.operation === 'write' && step.state === 'done')
        .reverse(),
      busy: isActive(s.turns.at(-1)?.phase),
    }))
  return (
    <Sidebar
      key={agent}
      agents={<AgentPicker />}
      extensions={
        agents.length ? () => store.setState({ extensions: true, extensionTab: '技能' }) : undefined
      }
      file={(session, step) => {
        select(session)
        store.setState({ right: true, selectedStep: step })
      }}
      change={(sessionId, action, title) =>
        dispatch(
          action === 'rename'
            ? { type: 'rename', sessionId, title: title! }
            : { type: 'organize', sessionId, action },
        )
      }
      {...{ current, select, create, items }}
      settings={() => store.setState({ settings: true })}
    />
  )
})
slots.register('main', function Conversation() {
  const prefs = useStore(store, (s) => s.prefs)
  const id = useStore(store, (s) => s.current)
  const session = useStore(store, (s) => s.sessions[id])
  const drafts = useStore(store, (s) => s.drafts)
  const workspace = useStore(store, (s) => s.sessions[id]?.workspace ?? s.workspace)
  const [writeFor, setWriteFor] = useState('')
  const [choice, choose] = useState({ session: '', model: '' })
  const singleSkill = useStore(store, (s) => s.singleSkill)
  const preferred = useStore(store, (s) => s.agents.find((a) => a.id === s.agent)?.providerId)
  const providerId =
    session?.providerId ??
    (choice.session === id && prefs.models.some((m) => m.id === choice.model)
      ? choice.model
      : preferred || prefs.active)
  const grantKey = id + '|' + workspace
  const writable = writeFor === grantKey && !!workspace
  const last = session?.turns.at(-1)
  return (
    <Chat
      key={id}
      demo={!!prefs.demo}
      model={session?.model ?? prefs.models.find((m) => m.id === providerId)?.model ?? ''}
      skill={singleSkill?.name}
      unselect={() => store.setState({ singleSkill: undefined })}
      models={prefs.models}
      providerId={providerId}
      choose={(model) => choose({ session: id, model })}
      skills={() => store.setState({ extensions: true, extensionTab: '技能' })}
      clear={() => store.setState({ workspace: '' })}
      configure={() => store.setState({ settings: true })}
      empty={!last}
      busy={isActive(last?.phase)}
      workspace={workspace}
      writable={isActive(last?.phase) ? !!last?.write : writable}
      permission={(enabled) => setWriteFor(enabled ? grantKey : '')}
      draft={drafts[id] ?? ''}
      change={(v) => store.setState({ drafts: { ...drafts, [id]: v } })}
      pick={pickWorkspace}
      send={(prompt) =>
        !prefs.demo && !session && !providerId
          ? store.setState({ settings: true })
          : dispatch({
              type: 'send',
              skillId: singleSkill?.id,
              providerId: providerId || undefined,
              agentId: store.getState().agent,
              sessionId: id,
              prompt,
              workspace,
              write: writable,
              submissionId: crypto.randomUUID(),
            })
      }
      stop={() => last && dispatch({ type: 'stop', sessionId: id, turnId: last.id })}
    >
      {session?.turns.map((turn) => (
        <Exchange
          reuse={() => store.setState({ drafts: { ...drafts, [id]: turn.prompt } })}
          summary={
            turn.steps?.length
              ? ['read', 'write', 'mcp']
                  .map((op, i) => {
                    const n = turn.steps!.filter((s) => s.operation === op && s.state === 'done').length
                    return n ? ['读取', '写入', 'MCP'][i] + ' ' + n + ' 次' : ''
                  })
                  .filter(Boolean)
                  .join(' · ')
              : ''
          }
          key={turn.id}
          prompt={turn.prompt}
          text={turn.text}
          status={labels[turn.phase]}
        >
          {turn.steps?.map((step) => (
            <Approval
              key={step.id}
              step={step}
              preview={() => store.setState({ right: true, selectedStep: step.id })}
              decide={(allow) =>
                dispatch({ type: 'decide', sessionId: id, turnId: turn.id, decisionId: step.id, allow })
              }
            />
          ))}
          {prefs.demo && turn.phase === 'approval' && (
            <Approval
              preview={() => store.setState({ right: true })}
              decide={(allow) => dispatch({ type: 'decide', sessionId: id, turnId: turn.id, allow })}
            />
          )}
        </Exchange>
      ))}
    </Chat>
  )
})
slots.register('rightbar', function Inspector() {
  const preview = useStore(store, (s) => s.sessions[s.current]?.turns.at(-1)?.preview)
  const session = useStore(store, (s) => s.sessions[s.current])
  const selected = useStore(store, (s) => s.selectedStep)
  const entries =
    session?.turns.flatMap((t) => (t.steps ?? []).map((step) => ({ step, turnId: t.id }))) ?? []
  const entry = entries.find((e) => e.step.id === selected) ?? entries.at(-1)
  return (
    <Details
      entries={entries.map((e) => e.step)}
      step={entry?.step}
      select={(id) => store.setState({ selectedStep: id })}
      reveal={() => {
        if (entry && session)
          void dispatch({
            type: 'reveal',
            sessionId: session.id,
            turnId: entry.turnId,
            stepId: entry.step.id,
          })
      }}
      preview={preview}
      close={() => store.setState({ right: false })}
    />
  )
})

export function App() {
  const prefs = useStore(store, (s) => s.prefs)
  const left = useStore(store, (s) => s.left)
  const right = useStore(store, (s) => s.right)
  const settings = useStore(store, (s) => s.settings)
  const error = useStore(store, (s) => s.error)
  const title = useStore(
    store,
    (s) => s.sessions[s.current]?.title || s.sessions[s.current]?.turns[0]?.prompt || '新建会话',
  )
  const [theme, setTheme] = useState(currentTheme)
  useEffect(connect, [])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (settings || store.getState().extensions) return
      if (event.ctrlKey && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        create()
      }
      if (event.key === 'Escape') store.setState({ right: false })
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [settings])
  return (
    <>
      <AppFrame
        engine={
          prefs.demo
            ? '本地演示'
            : !prefs.installed
              ? 'DSH 未安装'
              : prefs.active
                ? 'DSH · 已配置'
                : 'DSH · 待配置'
        }
        {...{ left, right, title }}
        toggleLeft={() => store.setState({ left: !left })}
        toggleRight={() => store.setState({ right: !right })}
        sidebar={slots.render('sidebar')}
        rightbar={slots.render('rightbar')}
      >
        {error && (
          <button role="alert" onClick={() => store.setState({ error: '' })}>
            {error} ×
          </button>
        )}
        {slots.render('main')}
      </AppFrame>
      <ExtensionPanel />
      {settings && (
        <Settings
          models={prefs.models}
          active={prefs.active}
          manage={prefs.demo ? undefined : manage}
          theme={theme}
          setTheme={(value) => {
            setTheme(value)
            applyTheme(value)
          }}
          close={() => store.setState({ settings: false })}
        />
      )}
    </>
  )
}
