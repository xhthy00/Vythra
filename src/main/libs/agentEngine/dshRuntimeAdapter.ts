import { organize } from '../../../common/organize'
import type { Extensions } from '../../extensions'
import { ToolGate } from '../../permissions/toolGate'
import { inspect } from '../../permissions/files'
import { shell } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import type { Runtime } from './runtime'
import type { SqliteStore } from '../../sqliteStore'
import type { Providers } from '../../providers'
import { Host } from '../dsh/host'
import { isActive, type Command, type Session } from '../../../shared/cowork'

export class DshRuntimeAdapter implements Runtime {
  private sessions = new Map<string, Session>()
  private running = new Map<string, AbortController>()
  private hosts = new Map<string, Host>()
  private listeners = new Set<(session: Session) => void>()
  private gate = new ToolGate(
    (s, kind) => {
      this.publish(s)
      if (!this.closed) this.db.log(s, kind)
    },
    240000,
    (agent, id) => this.extensions.authorize(agent, id),
  )
  private closed = false
  constructor(
    private db: SqliteStore,
    private providers: Providers,
    private root: string,
    private data: string,
    private extensions: Extensions,
  ) {
    for (const s of db.sessions()) this.sessions.set(s.id, s)
  }
  snapshot() {
    return [...this.sessions.values()]
  }
  subscribe(listener: (s: Session) => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  reset(id: string) {
    for (const key of this.running.keys())
      if (this.sessions.get(key)?.providerId === id) throw Error('请先停止使用此模型的任务')
    this.hosts.get(id)?.dispose()
  }
  private publish(s: Session) {
    if (this.closed) return
    s.version++
    this.db.save(s)
    for (const notify of this.listeners) notify(s)
  }
  execute(cmd: Command) {
    const old = this.sessions.get(cmd.sessionId)
    if (cmd.type === 'organize' || cmd.type === 'rename') {
      if (!old) throw Error('会话不存在')
      if (this.running.has(old.id)) throw Error('请先停止任务')
      const next = { ...old }
      organize(next, cmd)
      this.publish(next)
      this.sessions.set(next.id, next)
      return
    }
    if (old?.trashed) throw Error('请先恢复会话')
    if (cmd.type === 'reveal') {
      const step = old?.turns
        .find((t) => t.id === cmd.turnId)
        ?.steps?.find((step) => step.id === cmd.stepId)
      if (!old || !step || step.state !== 'done' || step.operation !== 'write') throw Error('产物不可用')
      const target = inspect(old.workspace, step.path)
      if (target.text !== step.content) throw Error('文件已被移除或修改')
      shell.showItemInFolder(target.file)
      return
    }
    if (cmd.type === 'decide') {
      return this.gate.decide(cmd.sessionId, cmd.turnId, cmd.decisionId ?? '', cmd.allow)
    }
    if (cmd.type !== 'send') {
      if (cmd.type !== 'stop' || old?.turns.at(-1)?.id !== cmd.turnId) throw Error('操作已失效')
      this.running.get(old.id)?.abort()
      return
    }
    if (cmd.submissionId && this.db.hasTurn(cmd.submissionId)) return
    if (this.running.has(cmd.sessionId) || isActive(old?.turns.at(-1)?.phase))
      throw Error('当前会话正在运行')
    if (!this.providers.list().installed) throw Error('DSH 运行时缺失，请运行 npm run dsh:prepare')
    const agentId = cmd.agentId ?? 'default'
    if (old && (old.agentId !== agentId || old.workspace !== cmd.workspace))
      throw Error('会话已绑定智能体和项目')
    this.extensions.assertAgent(agentId)
    const route = this.providers.route(
      old?.providerId ?? cmd.providerId ?? this.extensions.defaultModel(agentId),
    )
    const s: Session = old ?? {
      agentId,
      id: cmd.sessionId,
      workspace: cmd.workspace,
      providerId: route.id,
      model: route.model,
      turns: [],
      version: 0,
    }
    const input = this.extensions.prompt(agentId, s.workspace, cmd.prompt, cmd.skillId)
    const turn = {
      id: cmd.submissionId ?? crypto.randomUUID(),
      write: !!cmd.write && !!s.workspace,
      prompt: cmd.prompt,
      text: '',
      phase: 'running' as const,
    }
    s.updated = Date.now()
    s.turns.push(turn)
    try {
      this.publish(s)
    } catch {
      s.turns.pop()
      throw Error('无法保存会话')
    }
    this.sessions.set(s.id, s)
    this.db.log(s, 'turn.start')
    const controller = new AbortController()
    this.running.set(s.id, controller)
    if (!this.hosts.has(route.id)) {
      this.hosts.set(
        route.id,
        new Host(this.root, join(this.data, 'dsh-profile', route.id), route, () =>
          this.hosts.delete(route.id),
        ),
      )
    }
    void this.run(s, this.hosts.get(route.id)!, controller.signal, input)
  }
  private async run(s: Session, host: Host, signal: AbortSignal, input: string) {
    const turn = s.turns.at(-1)!
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      // One host can serve several conversations. Cancel only this wait during a cold start.
      await Promise.race([
        host.ready(),
        new Promise<never>((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
        ),
      ])
      signal.throwIfAborted()
      let sessionId = this.db.binding(s.id)
      if (!sessionId) {
        const cwd = s.workspace || this.extensions.profiles.home(s.agentId!)
        if (!s.workspace) mkdirSync(cwd, { recursive: true })
        const created = await host.call('create', { cwd, agentPreset: 'vythra' })
        signal.throwIfAborted()
        if (!created.sessionId) throw Error('无法创建会话')
        sessionId = created.sessionId
        this.db.bind(s.id, sessionId)
      }
      await host.call('selectModel', { sessionId, provider: 'vythra', model: s.model })
      signal.throwIfAborted()
      await host.run(
        sessionId,
        turn.id,
        input,
        signal,
        (text) => {
          turn.text = text
          if (!timer)
            timer = setTimeout(() => {
              timer = undefined
              this.publish(s)
            }, 70)
        },
        (msg, cancel) => this.gate.execute(s, msg, cancel),
        (connected) => {
          if (!connected && turn.phase === 'running') turn.phase = 'reconnecting'
          if (connected && turn.phase === 'reconnecting') turn.phase = 'running'
          this.publish(s)
          if (!this.closed) this.db.log(s, connected ? 'stream.connected' : 'stream.lost')
        },
      )
      turn.phase = 'completed'
    } catch {
      turn.phase = signal.aborted ? 'cancelled' : 'failed'
      if (!signal.aborted)
        turn.text += '\nDSH 请求未完成，请检查模型连接、运行时与会话状态。系统未自动重发。'
    } finally {
      clearTimeout(timer)
      this.running.get(s.id)?.abort()
      this.running.delete(s.id)
      if (!this.closed) this.db.log(s, 'turn.' + turn.phase)
      this.publish(s)
    }
  }
  dispose() {
    this.closed = true
    this.running.forEach((c) => c.abort())
    this.hosts.forEach((h) => h.dispose())
    this.listeners.clear()
    this.db.close()
  }
}
