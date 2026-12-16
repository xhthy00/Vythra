import { organize } from './organize'
import { isActive, type Session, type Command, type Turn } from '../shared/cowork'

// Deterministic in-memory scenarios. No file, network or model access.
export class DemoRuntime {
  private sessions = new Map<string, Session>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private listeners = new Set<(s: Session) => void>()

  subscribe(listener: (s: Session) => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  snapshot() {
    return structuredClone([...this.sessions.values()])
  }

  private publish(session: Session) {
    session.version++
    for (const notify of this.listeners) notify(structuredClone(session))
  }

  private stream(session: Session, turn: Turn, text: string, end: Turn['phase']) {
    turn.phase = 'running'
    const tick = () => {
      turn.text += text.slice(0, 2)
      text = text.slice(2)
      if (!text) {
        turn.phase = end
        this.timers.delete(session.id)
      } else {
        this.timers.set(session.id, setTimeout(tick, 60))
      }
      this.publish(session)
    }
    tick()
  }

  execute(cmd: Command) {
    const id = cmd.sessionId
    const existing = this.sessions.get(id)
    if (cmd.type === 'rename' || cmd.type === 'organize') {
      organize(existing, cmd)
      this.publish(existing!)
      return
    }
    const last = existing?.turns.at(-1)
    if (cmd.type !== 'send') {
      if (!existing || !last || last.id !== cmd.turnId || !isActive(last.phase))
        throw Error('此操作已失效')
      if (cmd.type === 'decide' && last.phase !== 'approval') throw Error('审批已结束')
      clearTimeout(this.timers.get(id))
      this.timers.delete(id)
      if (cmd.type === 'decide') {
        this.stream(
          existing,
          last,
          cmd.allow ? '\n已模拟批准。演示模式不会写入文件。' : '\n已拒绝，未修改文件。',
          'completed',
        )
      } else {
        last.phase = 'cancelled'
        this.publish(existing)
      }
      return
    }
    if (isActive(last?.phase)) throw Error('请先停止当前任务')
    const session: Session = existing ?? { id, workspace: cmd.workspace, turns: [], version: 0 }
    this.sessions.set(id, session)
    const turn: Turn = { id: crypto.randomUUID(), prompt: cmd.prompt, phase: 'running', text: '' }
    session.updated = Date.now()
    session.turns.push(turn)
    if (cmd.prompt.includes('审批')) {
      turn.preview = '# 项目笔记\n\n- 确认项目目标\n- 记录关键决策\n- 跟进待办事项'
      this.stream(session, turn, '已准备好示例笔记。请确认是否允许写入 notes.md。', 'approval')
    } else if (cmd.prompt.includes('断线')) {
      turn.phase = 'reconnecting'
      this.publish(session)
      this.timers.set(
        id,
        setTimeout(
          () => this.stream(session, turn, '连接已恢复。已模拟从中断位置继续接收事件。', 'completed'),
          1600,
        ),
      )
    } else if (cmd.prompt.includes('错误')) {
      this.stream(session, turn, '模拟请求失败。你可以修改内容后重新发送。', 'failed')
    } else {
      this.stream(
        session,
        turn,
        '这是本地流式回复演示，尚未连接模型。\n\n你可以点击停止中断输出，或发送「审批」「断线」「错误」体验其他会话状态。',
        'completed',
      )
    }
  }

  dispose() {
    this.timers.forEach((timer) => clearTimeout(timer))
    this.timers.clear()
    this.listeners.clear()
  }
}
