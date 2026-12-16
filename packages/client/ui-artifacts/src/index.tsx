import { Grid, StaticPage } from './Preview'
import { X, FolderOpen, Copy, Maximize2, Minimize2 } from 'lucide-react'
import { diffLines } from 'diff'
import { useState } from 'react'
import Markdown from 'react-markdown'
import css from './style.module.css'
type Step = {
  id: string
  path: string
  operation: string
  state: string
  note: string
  content?: string
  before?: string
}
type Props = {
  preview?: string
  close(): void
  step?: Step
  entries: Step[]
  select(id: string): void
  reveal(): void
}
function View({ step, reveal }: { step: Step; reveal(): void }) {
  const [tab, set] = useState(step.operation === 'write' ? 'diff' : 'preview')
  const [copied, say] = useState('')
  const content = step.content ?? ''
  return (
    <>
      <strong>{step.path}</strong>
      <p>{step.note}</p>
      {step.content !== undefined && (
        <>
          <div className={css.tabs}>
            {(step.operation === 'write' ? ['diff', 'preview', 'raw'] : ['preview', 'raw']).map(
              (key) => (
                <button key={key} aria-pressed={tab === key} onClick={() => set(key)}>
                  {key === 'diff' ? '变更' : key === 'raw' ? '源码' : '预览'}
                </button>
              ),
            )}
            <button
              title="复制内容"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(content)
                  say('已复制')
                } catch {
                  say('复制失败')
                }
                setTimeout(() => say(''), 1800)
              }}
            >
              <Copy size={15} />
              {copied}
            </button>
          </div>
          {tab === 'diff' ? (
            <pre>
              {(
                diffLines(step.before ?? '', content, { timeout: 80 }) ?? [
                  { removed: true, value: step.before },
                  { added: true, value: content },
                ]
              ).map((part, i) => (
                <span key={i} className={part.added ? css.add : part.removed ? css.remove : ''}>
                  {part.value
                    ?.split(/(?<=\n)/)
                    .map((line) => (part.added ? '+ ' : part.removed ? '- ' : '  ') + line)
                    .join('')}
                </span>
              ))}
            </pre>
          ) : tab === 'preview' && step.operation !== 'mcp' && /\.html?$/i.test(step.path) ? (
            <StaticPage text={content} />
          ) : tab === 'preview' && step.operation !== 'mcp' && /\.[ct]sv$/i.test(step.path) ? (
            <Grid text={content} sep={/\.tsv$/i.test(step.path) ? '\t' : ','} />
          ) : step.operation !== 'mcp' && tab === 'preview' && /\.md(x|own)?$/i.test(step.path) ? (
            <Markdown skipHtml disallowedElements={['img', 'a']} unwrapDisallowed>
              {content}
            </Markdown>
          ) : (
            <pre>{content}</pre>
          )}
        </>
      )}
      {step.state === 'done' && step.operation === 'write' && (
        <button onClick={reveal}>
          <FolderOpen size={16} />
          在文件夹中显示
        </button>
      )}
    </>
  )
}
export function Details({ preview, close, step, entries, select, reveal }: Props) {
  const [wide, expand] = useState(false)
  return (
    <div className={css.details} data-wide={wide}>
      <button
        style={{ float: 'right' }}
        title={wide ? '还原面板' : '展开面板'}
        onClick={() => expand(!wide)}
      >
        {wide ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
      </button>
      <button style={{ float: 'right' }} title="关闭详情" onClick={close}>
        <X size={17} />
      </button>
      <h3>任务详情</h3>
      {step ? (
        <>
          <select aria-label="工具记录" value={step.id} onChange={(e) => select(e.target.value)}>
            {entries.map((e, i) => (
              <option key={e.id} value={e.id}>
                {i + 1} · {e.operation === 'mcp' ? 'MCP' : e.operation === 'read' ? '读取' : '写入'}{' '}
                {e.path}
              </option>
            ))}
          </select>
          <View key={step.id} step={step} reveal={reveal} />
        </>
      ) : preview ? (
        <>
          <strong>notes.md</strong>
          <pre>{preview}</pre>
          <small>模拟预览 · 未写入磁盘</small>
        </>
      ) : (
        <small>当前会话暂无工具记录</small>
      )}
    </div>
  )
}
