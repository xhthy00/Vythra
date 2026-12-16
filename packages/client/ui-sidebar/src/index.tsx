import {
  Search,
  SquarePen,
  Settings2,
  Ellipsis,
  Pin,
  Blocks,
  Files,
  Trash2,
  X,
  History,
  Download,
  Pencil,
  Undo2,
} from 'lucide-react'
import { Mark } from '@vythra/ui-primitives'
import { useState, useRef, useEffect, type ReactNode } from 'react'
import css from './style.module.css'
type Item = {
  id: string
  title: string
  busy: boolean
  pinned?: boolean
  trashed?: boolean
  updated?: number
  matches: (q: string) => boolean
  files: { path: string; id: string }[]
}
type Props = {
  agents?: ReactNode
  items: Item[]
  current: string
  select(id: string): void
  create(): void
  settings(): void
  extensions?: () => void
  file(session: string, step: string): void
  change(
    id: string,
    action: 'rename' | 'pin' | 'unpin' | 'trash' | 'restore' | 'export',
    title?: string,
  ): void
}
function age(time?: number) {
  if (!time) return ''
  const mins = Math.floor((Date.now() - time) / 60000)
  return mins < 1
    ? '刚刚'
    : mins < 60
      ? mins + ' 分钟'
      : mins < 1440
        ? Math.floor(mins / 60) + ' 小时'
        : new Date(time).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}
export function Sidebar(p: Props) {
  const [view, set] = useState('最近会话')
  const [query, search] = useState('')
  const [menu, open] = useState('')
  const [title, edit] = useState('')
  const ref = useRef<HTMLDialogElement>(null)
  const item = p.items.find((s) => s.id === menu)
  const files = view === '我的文件',
    trash = view === '回收站'
  const q = query.trim().toLowerCase()
  const list = p.items.filter((s) => !!s.trashed === trash && (!q || s.matches(q)))
  const records = list.flatMap((s) =>
    s.files
      .filter((f) => !q || f.path.toLowerCase().includes(q) || s.title.toLowerCase().includes(q))
      .map((f) => ({ ...f, session: s })),
  )
  function mode(name: string) {
    set(name)
    search('')
  }
  useEffect(() => {
    if (menu) ref.current?.showModal()
  }, [menu])
  return (
    <nav className={css.nav}>
      <strong>
        <Mark size={25} />
        Vythra
        <button
          title="搜索会话"
          onClick={() => {
            mode('搜索会话')
          }}
        >
          <Search size={17} />
        </button>
      </strong>
      <button
        className={css.create}
        aria-label="新建会话"
        onClick={() => {
          mode('最近会话')
          p.create()
        }}
      >
        <SquarePen size={17} />
        新建会话<small>Ctrl N</small>
      </button>
      {p.extensions && (
        <button onClick={p.extensions}>
          <Blocks size={17} />
          技能与连接器
        </button>
      )}
      <button aria-pressed={files} onClick={() => mode(files ? '最近会话' : '我的文件')}>
        <Files size={17} />
        我的文件
      </button>
      {p.agents}
      <section className={css.section}>
        <small>{view}</small>
        {view !== '最近会话' && (
          <button title="返回会话" onClick={() => mode('最近会话')}>
            <X size={14} />
          </button>
        )}
      </section>
      {view !== '最近会话' && (
        <input
          autoFocus
          aria-label="搜索内容"
          placeholder={files ? '文件名或会话标题' : '标题、正文或文件名'}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <div>
        {files
          ? records.map((f) => (
              <button key={f.id} title={f.session.title} onClick={() => p.file(f.session.id, f.id)}>
                <Files size={14} />
                <span>{f.path}</span>
              </button>
            ))
          : list.map((s) => (
              <section className={css.row} key={s.id} data-current={s.id === p.current}>
                <button
                  title={s.title}
                  aria-current={s.id === p.current}
                  onClick={() => {
                    if (trash) {
                      edit(s.title)
                      open(s.id)
                    } else p.select(s.id)
                  }}
                >
                  {s.pinned && <Pin size={13} />}
                  <span>{s.title}</span>
                  <small>{s.busy ? '进行中' : age(s.updated)}</small>
                </button>
                <button
                  aria-label={'管理会话 ' + s.title}
                  onClick={() => {
                    edit(s.title.slice(0, 120))
                    open(s.id)
                  }}
                >
                  <Ellipsis size={15} />
                </button>
              </section>
            ))}
        {!(files ? records : list).length && (
          <small>
            {q ? '未找到匹配内容' : files ? '暂无已生成文件' : trash ? '回收站为空' : '暂无会话'}
          </small>
        )}
      </div>
      <button onClick={() => mode(trash ? '最近会话' : '回收站')}>
        {trash ? <History size={16} /> : <Trash2 size={16} />}
        {trash ? '最近会话' : '回收站'}
      </button>
      <button onClick={p.settings}>
        <Settings2 size={17} />
        设置
      </button>
      {item && (
        <dialog className={css.menu} ref={ref} onClose={() => open('')}>
          <header>
            管理会话
            <button title="关闭菜单" onClick={() => ref.current?.close()}>
              <X size={16} />
            </button>
          </header>
          <form
            method="dialog"
            onSubmit={(e) => {
              const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
              if (action) p.change(item.id, action as Parameters<Props['change']>[1], title.trim())
            }}
          >
            {item.trashed ? (
              <>
                <p>{item.title}</p>
                <button value="restore">
                  <Undo2 size={15} />
                  恢复会话
                </button>
              </>
            ) : (
              <>
                <input
                  aria-label="会话标题"
                  maxLength={120}
                  value={title}
                  onChange={(e) => edit(e.target.value)}
                />
                <button value="rename" disabled={item.busy || !title.trim()}>
                  <Pencil size={15} />
                  重命名
                </button>
                <button value={item.pinned ? 'unpin' : 'pin'} disabled={item.busy}>
                  <Pin size={15} />
                  {item.pinned ? '取消置顶' : '置顶'}
                </button>
                {p.extensions && (
                  <button value="export">
                    <Download size={15} />
                    导出 Markdown
                  </button>
                )}
                <button value="trash" disabled={item.busy}>
                  <Trash2 size={15} />
                  移到回收站
                </button>
                {item.busy && <small>停止任务后可整理会话</small>}
              </>
            )}
          </form>
        </dialog>
      )}
    </nav>
  )
}
