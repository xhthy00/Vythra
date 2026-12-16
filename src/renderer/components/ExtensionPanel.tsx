import { useState, useEffect, useRef } from 'react'
import { useStore } from 'zustand'
import { SlidersHorizontal, X, Plus, Bot, Code2, PenLine, ChartColumn, Palette } from 'lucide-react'
import { store, create } from '../store'
import { connection } from '../services/connection'
import type { Panel, ExtensionRequest } from '../../shared/extensions'
import css from './extensions.module.css'

const avatars = { 助手: Bot, 研发: Code2, 写作: PenLine, 分析: ChartColumn, 设计: Palette }
type Avatar = keyof typeof avatars
function Identity({
  model,
  avatar,
  change,
}: {
  model: string
  avatar: Avatar
  change: (model: string, avatar: Avatar) => void
}) {
  const models = useStore(store, (s) => s.prefs.models)
  return (
    <>
      <footer>
        {(Object.keys(avatars) as Avatar[]).map((a) => {
          const Icon = avatars[a]
          return (
            <button key={a} aria-pressed={a === avatar} onClick={() => change(model, a)}>
              <Icon size={14} />
              {a}
            </button>
          )
        })}
      </footer>
      <label>
        智能体默认模型
        <select
          style={{ width: '100%', marginTop: 6 }}
          value={model}
          onChange={(e) => change(e.target.value, avatar)}
        >
          <option value="">跟随全局默认模型</option>
          {model && !models.some((m) => m.id === model) && (
            <option disabled value={model}>
              原配置已删除，请重新选择
            </option>
          )}
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {m.model}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}
function switchTo(agent: string) {
  store.setState({ agent, workspace: '' })
  create()
}
export function AgentPicker() {
  const { agent, agents } = useStore(store)
  const Icon = avatars[agents.find((a) => a.id === agent)?.avatar as Avatar] ?? Bot
  if (!agents.length) return null
  return (
    <section className={css.picker}>
      <Icon size={17} />
      <select aria-label="当前智能体" value={agent} onChange={(e) => switchTo(e.target.value)}>
        {agents.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      <button
        title="智能体与扩展"
        aria-label="智能体与扩展"
        onClick={() => store.setState({ extensions: true, extensionTab: '指令与记忆' })}
      >
        <SlidersHorizontal size={16} />
      </button>
    </section>
  )
}
export function ExtensionPanel() {
  const open = useStore(store, (s) => s.extensions)
  return open ? <Manager /> : null
}
function Manager() {
  const dialog = useRef<HTMLDialogElement>(null)
  const { agent, current, sessions, workspace: folder } = store.getState()
  const workspace = sessions[current]?.workspace ?? folder
  const [panel, set] = useState<Panel>()
  const [tab, select] = useState(store.getState().extensionTab ?? '指令与记忆')
  const [filter, search] = useState('')
  const [only, enabled] = useState(false)
  const match = (t: { name: string; enabled: boolean; description?: string; body?: string }) =>
    (!only || t.enabled) &&
    [t.name, t.description, t.body].some((v) => v?.toLowerCase().includes(filter.trim().toLowerCase()))
  const visibleSkills = panel?.skills.filter(match) ?? []
  const [busy, loading] = useState(false)
  const [error, report] = useState('')
  const [saved, notify] = useState('')
  const [name, rename] = useState('')
  const [draft, edit] = useState({ instructions: '', memory: '', project: '' })
  const [identity, identify] = useState<{ providerId: string; avatar: Avatar }>({
    providerId: '',
    avatar: '助手',
  })
  const [fresh, customize] = useState<typeof identity>({ providerId: '', avatar: '助手' })
  const [newName, add] = useState('')
  const [url, address] = useState('')
  const [token, key] = useState('')
  async function run(action: ExtensionRequest['action']) {
    loading(true)
    report('')
    notify('')
    try {
      const p = await connection.extensions!({ agent, workspace, action })
      if (!p) throw Error('请打开正式桌面版')
      set(p)
      const selected = store.getState().singleSkill
      if (selected && !p.skills.some((s) => s.id === selected.id && s.enabled))
        store.setState({ singleSkill: undefined })
      store.setState({ agents: p.agents })
      if (agent !== p.agent) {
        switchTo(p.agent)
        select('指令与记忆')
        add('')
        address('')
        key('')
      }
      if (agent !== p.agent || action.type === 'list') {
        const profile = p.agents.find((a) => a.id === p.agent)!
        rename(profile.name)
        identify({ providerId: profile.providerId, avatar: profile.avatar as Avatar })
        edit({ instructions: p.instructions, memory: p.memory, project: p.project })
      }
      if (action.type === 'add') {
        address('')
        key('')
      }
      if (action.type === 'profile') notify('已保存，下轮对话生效')
    } catch (e) {
      report(e instanceof Error ? e.message.split('Error: ').at(-1)! : '操作失败')
    } finally {
      loading(false)
    }
  }
  useEffect(() => {
    dialog.current?.showModal()
    void run({ type: 'list' })
  }, [])
  return (
    <dialog className={css.panel} ref={dialog} onClose={() => store.setState({ extensions: false })}>
      <header>
        <h2>智能体与扩展</h2>
        <small>{panel?.agents.find((a) => a.id === panel.agent)?.name}</small>
        <button aria-label="关闭扩展" onClick={() => dialog.current?.close()}>
          <X size={18} />
        </button>
      </header>
      <div className={css.tabs}>
        {['指令与记忆', '技能', 'MCP 服务', '新建智能体'].map((t) => (
          <button
            disabled={busy}
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              select(t)
              search('')
              enabled(false)
              report('')
              notify('')
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {busy && <small role="status">处理中…</small>}
      {error && <p role="alert">{error}</p>}
      {panel && (
        <fieldset disabled={busy}>
          {tab === '新建智能体' && (
            <>
              <p>新助手有独立的会话、记忆、技能与工具授权。</p>
              <label>
                智能体名称
                <input maxLength={48} value={newName} onChange={(e) => add(e.target.value)} />
              </label>
              <Identity
                model={fresh.providerId}
                avatar={fresh.avatar}
                change={(providerId, avatar) => customize({ providerId, avatar })}
              />
              <button
                className={css.primary}
                disabled={!newName.trim()}
                onClick={() => run({ type: 'create', name: newName, ...fresh })}
              >
                <Plus size={15} />
                创建并切换
              </button>
            </>
          )}
          {tab === '指令与记忆' && (
            <>
              <label>
                名称
                <input maxLength={48} value={name} onChange={(e) => rename(e.target.value)} />
              </label>
              <Identity
                model={identity.providerId}
                avatar={identity.avatar}
                change={(providerId, avatar) => identify({ providerId, avatar })}
              />
              {(['instructions', 'memory', 'project'] as const).map((k, i) => (
                <label key={k}>
                  {['智能体指令', '长期记忆 · 所有项目', '项目记忆'][i]}
                  {k === 'project' && <small>{workspace || '选择工作区后可编辑'}</small>}
                  <textarea
                    aria-label={['智能体指令', '长期记忆', '项目记忆'][i]}
                    disabled={k === 'project' && !workspace}
                    maxLength={4000}
                    rows={3}
                    value={draft[k]}
                    onChange={(e) => edit({ ...draft, [k]: e.target.value })}
                  />
                </label>
              ))}
              <small>
                手动维护的记忆会随对话发送给模型。清空后保存即可停止注入，已有对话保留历史上下文。
              </small>
              <footer>
                <button
                  className={css.primary}
                  disabled={!name.trim()}
                  onClick={() => run({ type: 'profile', name, ...draft, ...identity })}
                >
                  保存配置
                </button>
                <small role="status">{saved}</small>
                {agent !== 'default' && (
                  <button
                    onClick={() => {
                      if (confirm('移除智能体及扩展授权？本地记忆文件将保留。'))
                        void run({ type: 'remove' })
                    }}
                  >
                    移除智能体
                  </button>
                )}
              </footer>
            </>
          )}
          {(tab === '技能' || tab === 'MCP 服务') && (
            <footer className={css.filter}>
              <input
                placeholder={tab === '技能' ? '搜索技能名称或指令' : '搜索工具名称或描述'}
                aria-label="搜索扩展"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
              <button aria-pressed={only} onClick={() => enabled(!only)}>
                仅看已启用
              </button>
            </footer>
          )}
          {tab === '技能' && (
            <>
              <p>展开查看技能全文。启用后会发送给模型，仅导入文本，不执行脚本。</p>
              <button onClick={() => run({ type: 'import' })}>
                <Plus size={16} />
                导入 SKILL.md
              </button>
              <small>
                {' '}
                {panel.skills.filter((s) => s.enabled).length} / {panel.skills.length} 项已启用
              </small>
              {!visibleSkills.length && <p>未找到匹配技能</p>}
              {visibleSkills.map((s) => (
                <article key={s.id}>
                  <footer>
                    <strong>{s.name}</strong>
                    <label>
                      <input
                        type="checkbox"
                        checked={s.enabled}
                        onChange={(e) => run({ type: 'skill', id: s.id, enabled: e.target.checked })}
                      />
                      启用
                    </label>
                    {s.source !== '内置' && (
                      <button onClick={() => run({ type: 'uninstall', id: s.id })}>卸载</button>
                    )}
                  </footer>
                  <small>{s.source}</small>
                  {s.enabled && (
                    <button
                      onClick={() => {
                        store.setState({ singleSkill: { id: s.id, name: s.name } })
                        dialog.current?.close()
                      }}
                    >
                      本轮只用此技能
                    </button>
                  )}
                  <details>
                    <summary>查看指令</summary>
                    <pre>{s.body}</pre>
                  </details>
                </article>
              ))}
            </>
          )}
          {tab === 'MCP 服务' && (
            <>
              <p>支持 Streamable HTTP。仅连接可信服务，刷新后需重新授权。每次调用都需要确认。</p>
              <label>
                服务地址
                <input
                  placeholder="https://example.com/mcp"
                  value={url}
                  onChange={(e) => address(e.target.value)}
                />
              </label>
              <label>
                Bearer 令牌（可选）
                <input
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(e) => key(e.target.value)}
                />
              </label>
              <button
                disabled={!url.trim()}
                className={css.primary}
                onClick={() => run({ type: 'add', url, token })}
              >
                添加并发现工具
              </button>
              {panel.servers.map((s) => (
                <article key={s.id}>
                  <footer>
                    <strong>{s.url}</strong>
                    <button onClick={() => run({ type: 'refresh', id: s.id })}>刷新</button>
                    <button onClick={() => run({ type: 'disconnect', id: s.id })}>移除</button>
                  </footer>
                  <small>
                    {s.error ||
                      s.tools.filter((t) => t.enabled).length + ' / ' + s.tools.length + ' 项已启用'}
                  </small>
                  {s.tools.length > 0 && (
                    <footer>
                      <small>匹配 {s.tools.filter(match).length} 项</small>
                      {[true, false].map((value) => (
                        <button
                          key={String(value)}
                          disabled={!s.tools.some((t) => match(t) && t.enabled !== value)}
                          onClick={() =>
                            run({
                              type: 'tools',
                              id: s.id,
                              tools: s.tools.filter(match).map((t) => t.id),
                              enabled: value,
                            })
                          }
                        >
                          {value ? '启用匹配项' : '停用匹配项'}
                        </button>
                      ))}
                    </footer>
                  )}
                  {s.tools.filter(match).map((t) => (
                    <section key={t.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={t.enabled}
                          onChange={(e) =>
                            run({ type: 'tool', id: s.id, tool: t.id, enabled: e.target.checked })
                          }
                        />
                        {t.name}
                      </label>
                      <small>{t.description}</small>
                      <details>
                        <summary>参数定义</summary>
                        <pre>{JSON.stringify(t.inputSchema, null, 2)}</pre>
                      </details>
                    </section>
                  ))}
                </article>
              ))}
            </>
          )}
        </fieldset>
      )}
    </dialog>
  )
}
