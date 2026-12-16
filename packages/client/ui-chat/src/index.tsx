import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUp,
  Square,
  FolderOpen,
  Radio,
  FileCheck2,
  Unplug,
  TriangleAlert,
  Blocks,
  FileSearch,
  NotebookPen,
  ListChecks,
  Copy,
  RotateCcw,
  X,
  Settings2,
} from 'lucide-react'
import Markdown from 'react-markdown'
import { Mark, Button } from '@vythra/ui-primitives'
import css from './style.module.css'

const examples = [
  ['流式回复', '演示流式回复', Radio],
  ['文件审批', '演示文件审批', FileCheck2],
  ['断线恢复', '模拟断线恢复', Unplug],
  ['错误处理', '模拟错误处理', TriangleAlert],
] as const
const templates = [
  [
    '审阅项目',
    '请审阅当前项目，列出主要模块、关键依赖和需要优先解决的问题，并给出验证步骤。',
    FileSearch,
  ],
  [
    '整理文档',
    '请根据当前项目的 README.md 整理一份安装与运行指南，标明需要确认的前置条件。',
    NotebookPen,
  ],
  ['拆解任务', '请将下面的目标拆解为可执行的步骤，为每一步列出交付物和验收标准。\n\n目标：', ListChecks],
] as const
type Props = {
  models: { id: string; name: string; model: string }[]
  providerId: string
  choose(id: string): void
  skill?: string
  unselect(): void
  skills(): void
  clear(): void
  demo: boolean
  model: string
  configure(): void
  empty: boolean
  busy: boolean
  draft: string
  writable: boolean
  permission(enabled: boolean): void
  workspace: string
  children: ReactNode
  change(v: string): void
  send(v: string): void
  stop(): void
  pick(): void
}
export function Chat(p: Props) {
  const list = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const following = useRef(true)
  useEffect(() => {
    if (list.current && following.current) list.current.scrollTop = list.current.scrollHeight
  }, [p.children])
  return (
    <div className={css.chat} data-empty={p.empty}>
      {p.empty ? (
        <div className={css.welcome}>
          <Mark size={54} />
          <h1>今天想完成什么？</h1>
        </div>
      ) : (
        <div
          className={css.history}
          ref={list}
          onScroll={(e) => {
            const el = e.currentTarget
            following.current = el.scrollHeight - el.clientHeight - el.scrollTop < 64
          }}
        >
          <div>{p.children}</div>
        </div>
      )}
      <div className={css.bottom}>
        <div className={css.composer}>
          {p.skill && (
            <button title="恢复全部已启用技能" onClick={p.unselect}>
              仅本轮 · {p.skill}
              <X size={12} />
            </button>
          )}
          <textarea
            ref={editor}
            aria-label="任务"
            placeholder={
              p.demo ? '输入任务，或试试下方的演示…' : '输入任务，Enter 发送，Shift + Enter 换行'
            }
            autoFocus
            maxLength={12000}
            value={p.draft}
            onChange={(e) => p.change(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) {
                e.preventDefault()
                if (!p.busy && p.draft.trim()) p.send(p.draft)
              }
            }}
          />
          <div>
            <button disabled={!p.empty} title="选择工作区" onClick={p.pick}>
              <FolderOpen size={16} />
              {p.workspace?.split(/[\\/]/).filter(Boolean).at(-1) || '选择工作区'}
            </button>
            {!p.demo && p.empty && p.workspace && (
              <button title="清除工作区" onClick={p.clear}>
                <X size={13} />
              </button>
            )}
            {!p.demo && p.workspace && (
              <select
                aria-label="文件权限"
                disabled={p.busy}
                value={p.writable ? 'write' : 'read'}
                onChange={(e) => p.permission(e.target.value === 'write')}
              >
                <option value="read">只读</option>
                <option value="write">工作区写入 · 逐次审批</option>
              </select>
            )}
            {!p.demo && (
              <>
                <button title="选择技能" onClick={p.skills}>
                  <Blocks size={16} />
                </button>
                <span className={css.flex} />
                {p.empty && p.models.length > 0 ? (
                  <select
                    aria-label="本次会话模型"
                    title="仅用于新会话"
                    value={p.providerId}
                    onChange={(e) => p.choose(e.target.value)}
                  >
                    {!p.models.some((m) => m.id === p.providerId) && (
                      <option value={p.providerId} disabled>
                        请选择模型
                      </option>
                    )}
                    {p.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} · {m.model}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button className={css.model} onClick={p.configure} title="模型设置">
                    {p.model || '配置模型'}
                  </button>
                )}
                {p.empty && p.models.length > 0 && (
                  <button aria-label="模型设置" onClick={p.configure}>
                    <Settings2 size={15} />
                  </button>
                )}
              </>
            )}
            <Button
              primary
              aria-label={p.busy ? '停止' : '发送'}
              disabled={!p.busy && !p.draft.trim()}
              onClick={() => (p.busy ? p.stop() : p.send(p.draft))}
            >
              {p.busy ? <Square size={15} fill="currentColor" /> : <ArrowUp size={20} />}
            </Button>
          </div>
        </div>
        {p.empty && !p.demo && (
          <div className={css.examples}>
            {templates.map(([title, text, Icon]) => (
              <button
                key={title}
                onClick={() => {
                  p.change((p.draft ? p.draft + '\n' : '') + text)
                  editor.current?.focus()
                }}
              >
                <Icon size={15} />
                {title}
              </button>
            ))}
          </div>
        )}
        {p.empty && p.demo && (
          <div className={css.examples}>
            {examples.map(([title, text, Icon]) => (
              <button key={title} onClick={() => p.send(text)}>
                <Icon size={15} />
                {title}
              </button>
            ))}
          </div>
        )}
      </div>
      <small>
        {p.demo ? (
          '演示模式 · 不会调用模型或读写项目文件'
        ) : (
          <span>{p.workspace ? '工作区 · ' + p.workspace : '内容由 AI 生成，请核对重要信息'}</span>
        )}
      </small>
    </div>
  )
}

export function Exchange({
  prompt,
  summary,
  reuse,
  text,
  status,
  children,
}: {
  prompt: string
  summary: string
  reuse(): void
  text: string
  status: string
  children?: ReactNode
}) {
  const [copied, set] = useState('')
  return (
    <article data-exchange className={css.turn}>
      <p>{prompt}</p>
      <div>
        <Mark size={23} />
        <div>
          <div className={css.markdown}>
            <Markdown skipHtml disallowedElements={['img', 'a']} unwrapDisallowed>
              {text}
            </Markdown>
          </div>
          <footer className={css.actions}>
            <small role="status">{status}</small>
            <small>{summary}</small>
            <button
              title="重新编辑"
              onClick={() => {
                reuse()
                document.querySelector('textarea')?.focus()
              }}
            >
              <RotateCcw size={14} />
            </button>
            {text && (
              <button
                title="复制回复"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(text)
                    set('已复制')
                  } catch {
                    set('复制失败')
                  }
                  setTimeout(() => set(''), 1800)
                }}
              >
                <Copy size={14} />
                {copied}
              </button>
            )}
          </footer>
          {children}
        </div>
      </div>
    </article>
  )
}
