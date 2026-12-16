import { useEffect, useRef, useState } from 'react'
import { X, Plus, Check, Trash2, Plug } from 'lucide-react'
import { Button } from '@vythra/ui-primitives'
import css from './style.module.css'

type Profile = { id: string; name: string; baseURL: string; model: string; hasKey: boolean }
type Draft = Omit<Profile, 'hasKey'> & { key: string }
type Action = { type: 'test' | 'save'; value: Draft } | { type: 'activate' | 'remove'; id: string }
type Props = {
  theme: string
  setTheme(v: string): void
  close(): void
  models: Profile[]
  active: string
  manage?: (cmd: Action) => Promise<Profile[]>
}
const blank: Draft = {
  id: '',
  name: 'DeepSeek',
  baseURL: 'https://api.deepseek.com/v1',
  model: 'deepseek-v4-flash',
  key: '',
}
function draft(m?: Profile): Draft {
  return m ? { id: m.id, name: m.name, model: m.model, baseURL: m.baseURL, key: '' } : blank
}

export function Settings({ theme, setTheme, close, models, active, manage }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [form, set] = useState(() => draft(models.find((m) => m.id === active)))
  const [busy, setBusy] = useState(false)
  const [message, say] = useState('')
  const [deleting, confirm] = useState(false)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  function select(m?: Profile) {
    set(draft(m))
    say('')
    confirm(false)
  }
  async function run(cmd: Action) {
    if (!manage) return
    setBusy(true)
    say('处理中…')
    try {
      const list = await manage(cmd)
      if (cmd.type === 'save')
        select(list.find((m) => (form.id ? m.id === form.id : m.id === list.at(-1)?.id)))
      if (cmd.type === 'remove') select()
      say(
        {
          test: '连接成功',
          save: '已保存，新会话将使用此模型',
          activate: '已设为默认模型',
          remove: '已删除配置',
        }[cmd.type],
      )
    } catch (error) {
      say(String(error).split('Error: ').at(-1) ?? '操作失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog className={css.dialog} ref={ref} aria-label="设置" onClose={close}>
      <header>
        <h2>设置</h2>
        <button title="关闭设置" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {manage && (
        <fieldset disabled={busy}>
          <header>
            <h3>模型配置</h3>
            <button onClick={() => select()}>
              <Plus size={16} />
              新增配置
            </button>
          </header>
          {models.length > 0 && (
            <div className={css.list}>
              {models.map((m) => (
                <button key={m.id} aria-pressed={form.id === m.id} onClick={() => select(m)}>
                  {active === m.id && <Check size={15} />}
                  {m.name}
                </button>
              ))}
            </div>
          )}
          {!form.id && (
            <label>
              服务预设
              <select
                value={form.baseURL}
                onChange={(e) => {
                  const baseURL = e.target.value
                  set(
                    baseURL === blank.baseURL
                      ? blank
                      : { id: '', name: baseURL ? '本地模型' : '', baseURL, model: '', key: '' },
                  )
                  say('')
                }}
              >
                <option value={blank.baseURL}>DeepSeek</option>
                <option value="http://127.0.0.1:11434/v1">Ollama · 本地</option>
                <option value="http://127.0.0.1:1234/v1">LM Studio · 本地</option>
                <option value="">自定义 OpenAI 兼容服务</option>
                {form.baseURL &&
                  ![blank.baseURL, 'http://127.0.0.1:11434/v1', 'http://127.0.0.1:1234/v1'].includes(
                    form.baseURL,
                  ) && <option value={form.baseURL}>自定义地址</option>}
              </select>
            </label>
          )}
          <div className={css.grid}>
            <label>
              配置名称
              <input value={form.name} onChange={(e) => set({ ...form, name: e.target.value })} />
            </label>
            <label>
              模型 ID
              <input
                disabled={!!form.id}
                value={form.model}
                onChange={(e) => set({ ...form, model: e.target.value })}
              />
            </label>
          </div>
          <label>
            服务地址 · OpenAI 兼容
            <input
              disabled={!!form.id}
              value={form.baseURL}
              onChange={(e) => set({ ...form, baseURL: e.target.value })}
            />
          </label>
          <label>
            API Key
            <input
              autoComplete="off"
              type="password"
              value={form.key}
              placeholder={
                models.find((m) => m.id === form.id)?.hasKey
                  ? '已加密保存，留空保持不变'
                  : '输入密钥，本机接口可留空'
              }
              onChange={(e) => set({ ...form, key: e.target.value })}
            />
          </label>
          <small>测试会向该地址发送一次简短请求，可能产生费用。更换地址或模型请新增配置。</small>
          <footer>
            {form.id && (
              <button title="删除配置" onClick={() => confirm(true)}>
                <Trash2 size={16} />
              </button>
            )}
            {form.id && form.id !== active && (
              <button onClick={() => run({ type: 'activate', id: form.id })}>设为默认</button>
            )}
            <button onClick={() => run({ type: 'test', value: form })}>
              <Plug size={15} />
              测试连接
            </button>
            <Button primary onClick={() => run({ type: 'save', value: form })}>
              保存并启用
            </Button>
          </footer>
          {deleting && (
            <div>
              删除后关联会话只能查看历史。<button onClick={() => confirm(false)}>取消</button>
              <button onClick={() => run({ type: 'remove', id: form.id })}>确认删除</button>
            </div>
          )}
          {message && <p role="status">{message}</p>}
        </fieldset>
      )}
      <header>
        <label htmlFor="appearance">外观</label>
        <select id="appearance" value={theme} onChange={(e) => setTheme(e.target.value)}>
          <option value="system">跟随系统</option>
          <option value="light">浅色</option>
          <option value="dark">深色</option>
        </select>
      </header>
    </dialog>
  )
}
