import { Button } from '@vythra/ui-primitives'
import { FilePenLine, FileText } from 'lucide-react'
import css from './style.module.css'
type Step = {
  path: string
  operation: 'read' | 'write' | 'mcp'
  content?: string
  state: string
  note: string
}
export function Approval({
  step,
  decide,
  preview,
}: {
  step?: Step
  decide(allow: boolean): void
  preview(): void
}) {
  const pending = !step || step.state === 'pending'
  return (
    <section className={css.card} data-pending={pending}>
      {step && (
        <button className={css.file} onClick={preview}>
          {step.operation === 'read' ? <FileText size={18} /> : <FilePenLine size={18} />}
          <span>{step.path}</span>
          <small>{step.note}</small>
        </button>
      )}
      {pending && step?.operation === 'mcp' && (
        <pre
          style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 180, overflow: 'auto' }}
        >
          {step.path}
          {'\n'}
          {step.content}
        </pre>
      )}
      {pending && (
        <div role="group" aria-label={step?.operation === 'mcp' ? 'MCP 审批' : '文件审批'}>
          <button onClick={preview}>{step?.operation === 'mcp' ? '查看参数' : '查看变更'}</button>
          <Button onClick={() => decide(false)}>拒绝</Button>
          <Button primary onClick={() => decide(true)}>
            允许一次
          </Button>
        </div>
      )}
    </section>
  )
}
