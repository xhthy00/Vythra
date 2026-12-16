import type { Extensions } from '../extensions'
import { z } from 'zod'
import { commit, inspect, FileError, validateText } from './files'
import type { Session, FileStep } from '../../shared/cowork'

const path = z.string().min(1).max(1024)
const base = { callId: z.string().min(1).max(256) }
const request = z.discriminatedUnion('operation', [
  z.object({
    ...base,
    operation: z.literal('mcp'),
    args: z.strictObject({ tool: z.uuid(), input: z.string().max(12000) }),
  }),
  z.object({ ...base, operation: z.literal('read'), args: z.strictObject({ path }) }),
  z.object({
    ...base,
    operation: z.literal('write'),
    args: z.strictObject({ path, content: z.string().max(131072) }),
  }),
])
export class ToolGate {
  private pending = new Map<
    string,
    { session: string; turn: string; finish: (allow: boolean, expired?: boolean) => void }
  >()
  constructor(
    private save: (s: Session, kind: string) => void,
    private ttl = 240000,
    private authorize?: Extensions['authorize'],
  ) {}
  decide(session: string, turn: string, id: string, allow: boolean) {
    const p = this.pending.get(id)
    if (!p || p.session !== session || p.turn !== turn) throw Error('审批无效或已处理')
    p.finish(allow)
  }
  async execute(s: Session, raw: unknown, signal: AbortSignal): Promise<string> {
    const parsed = request.safeParse(raw)
    const t = s.turns.at(-1)!
    if (!parsed.success || signal.aborted || !['running', 'approval', 'reconnecting'].includes(t.phase))
      return '无效的工具请求'
    const { operation, args, callId } = parsed.data
    const steps = (t.steps ??= [])
    if (s.turns.some((turn) => turn.steps?.some((step) => step.callId === callId)))
      return '该调用已处理，不重复执行'
    if (steps.length >= 40) return '本轮工具调用次数已达上限'
    const step: FileStep = {
      id: crypto.randomUUID(),
      callId,
      operation,
      path: operation === 'mcp' ? 'MCP' : args.path,
      state: 'pending',
      at: Date.now(),
      note: '',
    }
    steps.push(step)
    const finish = (state: FileStep['state'], note: string) => {
      step.state = state
      step.note = note
      if (t.phase === 'approval' && !steps.some((item) => item.state === 'pending')) t.phase = 'running'
      this.save(s, operation + '.' + state)
      return note
    }
    const fail = (error: unknown) =>
      finish(
        'failed',
        operation === 'mcp'
          ? 'MCP 调用失败或授权已撤销，请核对服务状态，勿自动重试'
          : error instanceof FileError
            ? error.message
            : '文件操作失败，请检查路径或文件权限',
      )
    try {
      let perform: () => Promise<string>
      if (operation === 'mcp') {
        const grant = this.authorize?.(s.agentId ?? 'default', args.tool)
        if (!grant) return finish('denied', 'MCP 工具未授权')
        const input = JSON.parse(args.input)
        if (!input || typeof input !== 'object' || Array.isArray(input))
          return finish('denied', '参数须为 JSON 对象')
        step.path = grant.label
        step.content = JSON.stringify(input)
        step.note = '参数将发送到外部服务，可能产生副作用'
        perform = async () => {
          const result = await grant.run(input, signal)
          finish(result.failed ? 'failed' : 'done', result.failed ? '服务报告错误' : '已调用')
          return result.text
        }
      } else {
        if (!s.workspace) return finish('denied', '没有选择工作区，无法访问文件')
        if (operation === 'write' && !t.write)
          return finish('denied', '只读模式，用户需选择工作区写入后重试')
        const old = inspect(s.workspace, args.path)
        if (operation === 'read') {
          if (old.text === undefined) return finish('failed', '文件不存在')
          step.content = old.text
          finish('done', '已读取')
          return old.text
        }
        validateText(args.content)
        step.before = old.text
        step.content = args.content
        step.note = old.text === undefined ? '新建文件' : '替换现有内容'
        perform = async () => {
          commit(s.workspace, args.path, old.token, args.content)
          return finish('done', '已写入 ' + args.path)
        }
      }
      step.expires = Date.now() + this.ttl
      t.phase = 'approval'
      this.save(s, operation + '.pending')
      return await new Promise<string>((resolve) => {
        const abort = () => settle(false, true)
        const timer = setTimeout(abort, this.ttl)
        const settle = (allow: boolean, expired = false) => {
          if (!this.pending.delete(step.id)) return
          clearTimeout(timer)
          signal.removeEventListener('abort', abort)
          try {
            if (
              expired ||
              signal.aborted ||
              Date.now() >= step.expires! ||
              s.turns.at(-1) !== t ||
              (operation === 'write' && !t.write)
            )
              return resolve(finish('expired', '审批已失效，未执行'))
            if (!allow) return resolve(finish('denied', '用户已拒绝，不要重试'))
            step.state = 'committing'
            this.save(s, operation + '.approved')
            resolve(perform().catch(fail))
          } catch (error) {
            resolve(fail(error))
          }
        }
        this.pending.set(step.id, { session: s.id, turn: t.id, finish: settle })
        signal.addEventListener('abort', abort, { once: true })
        if (signal.aborted) abort()
      })
    } catch (error) {
      return fail(error)
    }
  }
}
