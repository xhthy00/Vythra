import { defineTool } from '@deepseek-ai/dsh-tools'
import { randomUUID } from 'node:crypto'

export const name = 'vythra-files'
export const inject = ['tools']

function invoke(operation, args, exec) {
  const sessionId = exec.sessionId ?? exec.session?.id ?? exec.agent?.session?.id ?? exec.agent?.id
  const id = randomUUID()
  return new Promise((resolve, reject) => {
    const finish = (result) => {
      process.off('message', receive)
      exec.signal?.removeEventListener('abort', cancel)
      resolve(result)
    }
    const receive = (msg) => {
      if (msg?.id === id) finish(msg.result)
    }
    const cancel = () => {
      if (process.connected) process.send({ type: 'cancel', id })
      finish('操作已取消')
    }
    if (!process.connected || exec.signal?.aborted) return reject(Error('桌面连接不可用'))
    process.on('message', receive)
    exec.signal?.addEventListener('abort', cancel, { once: true })
    process.send({ type: 'tool', id, sessionId, callId: exec.callId, operation, args })
  })
}
export function apply(ctx) {
  ctx.tools.register(
    defineTool({
      name: 'vythra_mcp',
      description:
        'Use only an MCP tool id listed in the current user context. Requires approval. Never retry denied calls.',
      parameters: {
        tool: { type: 'string', required: true, description: 'Listed tool id' },
        input: { type: 'string', required: true, description: 'JSON object serialized as a string' },
      },
      timeoutMs: 330000,
      output: { schema: { type: 'json' }, render: (_, text) => [{ type: 'text', text: String(text) }] },
      execute: (args, exec) => invoke('mcp', args, exec),
    }),
  )
  for (const op of ['read', 'write']) {
    const parameters = {
      path: { type: 'string', required: true, description: 'Relative path inside the selected project' },
    }
    if (op === 'write')
      parameters.content = { type: 'string', required: true, description: 'Complete UTF-8 text to save' }
    ctx.tools.register(
      defineTool({
        name: 'vythra_' + op,
        description:
          op === 'read'
            ? 'Read a UTF-8 text file from the selected workspace.'
            : 'Propose creating or replacing a UTF-8 workspace file. Always wait for approval. Do not retry denied operations.',
        parameters,
        timeoutMs: 330000,
        output: {
          schema: { type: 'json' },
          render: (_, text) => [{ type: 'text', text: String(text) }],
        },
        execute: (args, exec) => invoke(op, args, exec),
      }),
    )
  }
}
