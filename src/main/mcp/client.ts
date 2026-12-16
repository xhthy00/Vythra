import { z } from 'zod'
import type { Tool } from '../../shared/extensions'

export function endpoint(raw: string) {
  const url = new URL(raw)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(url.protocol === 'https:' || (local && url.protocol === 'http:'))
  )
    throw Error('请使用 HTTPS 或本机 HTTP 地址，凭据请单独填写')
  return url.href
}

const page = z.object({
  nextCursor: z.string().optional(),
  tools: z.array(
    z.object({
      name: z.string().regex(/^[\w.-]{1,128}$/),
      description: z.string().max(4096).default(''),
      inputSchema: z.record(z.string(), z.unknown()),
    }),
  ),
})

// Read just the matching JSON-RPC frame, even when the server keeps SSE open.
async function result(response: Response, id: number) {
  if (!response.body) throw Error('empty response')
  const stream = response.headers.get('content-type')?.includes('text/event-stream')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = '',
    size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      size += value?.length ?? 0
      if (size > 524288) throw Error('response too large')
      buffer += decoder.decode(value, { stream: !done })
      const frames = stream ? buffer.split(/\r?\n\r?\n/) : [buffer]
      buffer = done ? '' : frames.pop()!
      for (const frame of frames) {
        const raw = stream
          ? frame
              .split(/\r?\n/)
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5))
              .join('\n')
          : frame
        if (!raw.trim()) continue
        const msg = JSON.parse(raw)
        if (msg.id !== id) continue
        if (msg.jsonrpc !== '2.0' || msg.error || !msg.result) throw Error('MCP error')
        return msg.result
      }
      if (done) throw Error('missing response')
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
}
export class McpClient {
  private headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  }
  private seq = 0
  constructor(
    private url: string,
    token: string,
    private signal: AbortSignal,
  ) {
    if (token) this.headers.Authorization = 'Bearer ' + token
  }
  private async rpc(method: string, params: unknown, notification = false) {
    const id = notification ? undefined : ++this.seq
    const res = await fetch(this.url, {
      method: 'POST',
      headers: this.headers,
      signal: this.signal,
      redirect: 'error',
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    })
    if (!res.ok || !id) {
      void res.body?.cancel()
      if (!res.ok) throw Error('MCP HTTP ' + res.status)
      return
    }
    const sid = res.headers.get('mcp-session-id')
    if (method === 'initialize' && sid) this.headers['Mcp-Session-Id'] = sid
    return result(res, id)
  }
  async initialize() {
    const init = await this.rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'Vythra', version: '0.1.0' },
    })
    if (!['2025-03-26', '2025-06-18', '2025-11-25'].includes(init.protocolVersion))
      throw Error('unsupported MCP version')
    this.headers['MCP-Protocol-Version'] = init.protocolVersion
    await this.rpc('notifications/initialized', {}, true)
  }
  async list() {
    await this.initialize()
    const tools: Tool[] = []
    let cursor: string | undefined
    for (let i = 0; i < 10; i++) {
      const part = page.parse(await this.rpc('tools/list', { cursor }))
      for (const tool of part.tools) {
        if (
          tools.length >= 128 ||
          tools.some((t) => t.name === tool.name) ||
          JSON.stringify(tool).length > 12000
        )
          throw Error('invalid tool list')
        tools.push({ ...tool, id: crypto.randomUUID(), enabled: false })
      }
      cursor = part.nextCursor
      if (!cursor) return tools
    }
    throw Error('too many pages')
  }
  async call(name: string, input: object, allowed: () => boolean) {
    await this.initialize()
    if (!allowed()) throw Error('revoked')
    const data = await this.rpc('tools/call', { name, arguments: input })
    return {
      failed: !!data.isError,
      text: JSON.stringify(data.structuredContent ?? data.content ?? []).slice(0, 16000),
    }
  }
  close() {
    if (this.headers['Mcp-Session-Id'])
      void fetch(this.url, {
        method: 'DELETE',
        headers: this.headers,
        redirect: 'error',
        signal: AbortSignal.timeout(2000),
      })
        .then((r) => r.body?.cancel())
        .catch(() => {})
  }
}
