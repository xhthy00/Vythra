import { isActive, type Session, type Command } from '../shared/cowork'
export function organize(
  session: Session | undefined,
  cmd: Extract<Command, { type: 'organize' | 'rename' }>,
) {
  if (!session) throw Error('会话不存在')
  if (cmd.type === 'rename') session.title = cmd.title
  else if (cmd.action === 'pin' || cmd.action === 'unpin') session.pinned = cmd.action === 'pin'
  else if (cmd.action === 'trash' || cmd.action === 'restore') {
    if (isActive(session.turns.at(-1)?.phase)) throw Error('请先停止任务')
    session.trashed = cmd.action === 'trash'
  } else throw Error('请在桌面版导出')
}
export function markdown(s: Session) {
  return [
    '# ' + (s.title || s.turns[0].prompt.split('\n')[0]),
    ...s.turns.flatMap((t) => ['## 用户', t.prompt, '## Vythra', t.text]),
  ].join('\n\n')
}
