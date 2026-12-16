import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import type { Route } from '../../providers'

const disabled = [
  'session-title-llm',
  'tool-working-directory',
  'tool-agent-team',
  'session-telemetry-otel',
  'desktop-product-telemetry',
  'product-analytics',
  'session-log-deepseek',
  'llm-deepseek',
  'llm-deepseek-account',
]

// Keys are resolved by DSH from its private launch environment.
function overlay(route: Route, root: string) {
  return [
    ...disabled.map((id) => ({ id, disabled: true })),
    {
      id: 'llm-pi-ai',
      config: {
        providers: {
          vythra: {
            apiKeyEnv: 'VYTHRA_MODEL_CREDENTIAL',
            api: 'openai-completions',
            baseURL: route.baseURL,
            models: [{ id: route.model, name: route.model, contextWindow: 32000 }],
          },
        },
      },
    },
    {
      insert: [
        { id: 'vythra-tools', name: join(root, 'vythra-tools.mjs').replaceAll('\\', '/') },
        {
          id: 'preset-vythra',
          name: '@deepseek-ai/dsh-agent-preset',
          config: { id: 'vythra', plugins: [] },
        },
      ],
    },
  ]
}

type Frame = {
  type: string
  cursor?: number
  records?: Frame[]
  frame?: { type: string; chunk?: { type: string; text?: string } }
  event?: {
    seq?: number
    type: string
    data?: { message?: { content?: { type: string; text?: string }[] }; reason?: { kind?: string } }
  }
}
type Listener = (frame: Frame) => void

export class Host {
  private child?: ChildProcess
  private socket?: WebSocket
  private origin = ''
  private authURL!: URL
  private cookie = ''
  private listeners = new Map<string, Listener>()
  private startup?: Promise<void>
  private tools = new Map<string, (msg: unknown, signal: AbortSignal) => Promise<string>>()
  private pending = new Map<string, AbortController>()
  private closed = false
  private abort = new AbortController()
  constructor(
    private root: string,
    private home: string,
    private route: Route,
    private disconnected: () => void,
  ) {}
  ready() {
    return (this.startup ??= this.launch().catch((error) => {
      this.dispose()
      throw error
    }))
  }
  private async launch() {
    mkdirSync(this.home, { recursive: true })
    const patch = join(this.home, 'vythra.patch.yml')
    writeFileSync(patch, JSON.stringify(overlay(this.route, this.root)), { mode: 0o600 })
    const env: NodeJS.ProcessEnv = {}
    for (const key of [
      'PATH',
      'SystemRoot',
      'WINDIR',
      'TEMP',
      'TMP',
      'TMPDIR',
      'USERPROFILE',
      'HOME',
      'APPDATA',
      'LOCALAPPDATA',
      'COMSPEC',
      'PATHEXT',
      'LANG',
      'ProgramData',
      'ProgramFiles',
      'PROCESSOR_ARCHITECTURE',
    ]) {
      if (process.env[key]) env[key] = process.env[key]
    }
    Object.assign(env, {
      DSH_HOME: this.home,
      DSH_AGENTS_HOME: join(this.home, 'agents'),
      DSH_PERMISSION_MODE: 'read-only',
      DSH_TELEMETRY_DISABLED: '1',
      VYTHRA_MODEL_CREDENTIAL: this.route.key || 'local',
    })
    const child = spawn(
      join(this.root, process.platform === 'win32' ? 'node.exe' : 'node'),
      [
        join(this.root, 'node_modules/@deepseek-ai/dsh/lib/bin.js'),
        'web',
        '--patch',
        patch,
        '--no-open',
        '--host',
        '127.0.0.1',
        '--port',
        '0',
      ],
      { cwd: this.home, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] },
    )
    this.child = child
    child.on('message', async (msg) => {
      if (
        !msg ||
        typeof msg !== 'object' ||
        !('id' in msg) ||
        typeof msg.id !== 'string' ||
        !('type' in msg)
      )
        return
      const { id } = msg
      if (msg.type === 'cancel') {
        this.pending.get(id)?.abort()
        return
      }
      if (msg.type !== 'tool' || !('sessionId' in msg) || typeof msg.sessionId !== 'string') return
      const controller = new AbortController()
      this.pending.set(id, controller)
      const handler = this.tools.get(msg.sessionId)
      let result = '会话已失效'
      try {
        if (handler) result = await handler(msg, controller.signal)
      } catch {
        result = '工具操作失败'
      } finally {
        this.pending.delete(id)
      }
      if (child.connected) child.send({ id, result }, () => {})
    })
    const deadline = AbortSignal.any([this.abort.signal, AbortSignal.timeout(120000)])
    const launch = await new Promise<URL>((resolve, reject) => {
      let log = ''
      const read = (chunk: Buffer) => {
        log = (log + chunk.toString()).slice(-8192)
        const match = log.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[\w.-]+(?=\s)/)
        if (match) {
          child.stdout!.off('data', read)
          child.stderr!.off('data', read)
          child.stdout!.resume()
          child.stderr!.resume()
          resolve(new URL(match[0]))
        }
      }
      child.stdout!.on('data', read)
      child.stderr!.on('data', read)
      child.once('error', () => reject(Error('DSH 启动失败，请检查运行时文件')))
      child.once('exit', () => {
        reject(Error('DSH 已退出'))
        this.dispose()
      })
      deadline.addEventListener('abort', () => reject(Error('DSH 启动超时或已停止')), { once: true })
    })
    this.origin = launch.origin
    launch.pathname = '/connect'
    launch.searchParams.set('interactions', 'answer')
    this.authURL = launch
    await this.connect(deadline)
  }
  private async authorize(deadline: AbortSignal) {
    const auth = await fetch(this.authURL, { redirect: 'manual', signal: deadline })
    this.cookie = auth.headers
      .getSetCookie()
      .map((x) => x.split(';')[0])
      .join('; ')
    await auth.body?.cancel()
    if (!this.cookie || auth.status >= 400) throw Error('DSH 鉴权失败')
    deadline.throwIfAborted()
  }
  private async reconnect() {
    for (const listener of this.listeners.values()) listener({ type: 'interrupted' })
    for (const delay of [200, 600, 1600]) {
      await new Promise((r) => setTimeout(r, delay))
      if (this.closed) return
      try {
        await this.connect(AbortSignal.timeout(6000))
        for (const listener of this.listeners.values()) listener({ type: 'resume' })
        return
      } catch {
        this.socket?.close()
      }
    }
    this.dispose()
    throw Error('DSH 连接中断')
  }
  private async connect(deadline: AbortSignal) {
    await this.authorize(deadline)
    this.abort.signal.throwIfAborted()
    let ready = false
    // Node's WebSocket constructor supports upgrade headers in the options object.
    const socket = new WebSocket(this.origin.replace('http:', 'ws:') + '/api/remote.mux', {
      headers: { cookie: this.cookie },
    } as unknown as string[])
    this.socket = socket
    const events = crypto.randomUUID()
    await new Promise<void>((resolve, reject) => {
      deadline.addEventListener('abort', () => reject(Error('DSH 握手超时')), { once: true })
      socket.onopen = () => this.open(events, '$events', {})
      socket.onclose = socket.onerror = () => {
        if (socket !== this.socket || this.closed) return
        this.socket = undefined
        socket.close()
        reject(Error('DSH 连接中断'))
        if (ready) {
          this.startup = this.reconnect()
          void this.startup.catch(() => {})
        }
      }
      socket.onmessage = (e) => {
        if (socket !== this.socket || this.closed) return
        try {
          const msg = JSON.parse(String(e.data))
          if (msg.type === 'item') {
            if (msg.streamId === events && msg.value?.type === 'ready') {
              ready = true
              resolve()
            } else this.listeners.get(msg.streamId)?.(msg.value)
          } else if (msg.type === 'error' || msg.type === 'end') {
            if (msg.streamId === events) this.dispose()
            else this.listeners.get(msg.streamId)?.({ type: 'lost' })
          }
        } catch {
          this.dispose()
        }
      }
    })
  }
  private open(streamId: string, endpoint: string, args: object) {
    this.socket!.send(JSON.stringify({ type: 'open', streamId, endpoint, payload: { args } }))
  }
  async call(method: string, request: object) {
    const response = await fetch(this.origin + '/api/session/' + method, {
      method: 'POST',
      redirect: 'error',
      headers: { cookie: this.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: crypto.randomUUID(),
        method: 'session/' + method,
        payload: { args: { request } },
      }),
      signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(30000)]),
    })
    const body = (await response.json()) as {
      result?: { ok: boolean; value: { sessionId?: string; accepted?: boolean } }
    }
    if (!response.ok || !body.result?.ok) throw Error('DSH ' + method + ' 请求失败')
    return body.result.value
  }
  async run(
    sessionId: string,
    requestId: string,
    prompt: string,
    signal: AbortSignal,
    onText: (value: string) => void,
    onTool: (msg: unknown, cancel: AbortSignal) => Promise<string>,
    onConnection: (connected: boolean) => void,
  ) {
    const streamId = crypto.randomUUID()
    let text = '',
      submitted = false
    const timeout = AbortSignal.timeout(10 * 60 * 1000)
    const guard = AbortSignal.any([signal, timeout, this.abort.signal])
    guard.throwIfAborted()
    let cursor = -1
    const follow = () =>
      this.open(streamId, 'session/follow', {
        request: { address: { kind: 'session', sessionId }, assistantStream: true, activate: true },
      })
    this.tools.set(sessionId, (msg, cancel) => onTool(msg, AbortSignal.any([guard, cancel])))
    try {
      await new Promise<void>((resolve, reject) => {
        guard.addEventListener('abort', () => reject(Error('会话中断')), { once: true })
        const receive: Listener = (f) => {
          if (f.type === 'interrupted') {
            onConnection(false)
            return
          }
          if (f.type === 'resume') {
            follow()
            return
          }
          if (f.type === 'snapshot') {
            onConnection(true)
            if (submitted) {
              for (const row of f.records ?? []) receive({ type: 'event', event: row.event })
              return
            }
            cursor = f.cursor ?? -1
          }
          if (f.event?.seq !== undefined) {
            if (f.event.seq <= cursor) return
            cursor = f.event.seq
          }
          if (f.type === 'lost') return reject(Error('DSH 事件流中断'))
          if (f.type === 'snapshot' && !submitted) {
            submitted = true
            this.call('prompt', {
              sessionId,
              requestId,
              content: [{ type: 'text', text: prompt }],
              mode: 'queue',
            })
              .then((value) => {
                if (!value.accepted) reject(Error('DSH 未接收请求'))
              })
              .catch(reject)
          }
          if (!submitted || guard.aborted) return
          const chunk = f.frame?.chunk
          if (f.type === 'assistant-stream' && chunk?.type === 'text-delta') {
            text += chunk.text ?? ''
            onText(text)
          }
          const evt = f.event
          if (evt?.type === 'assistant/message') {
            const final = evt.data?.message?.content
              ?.filter((b) => b.type === 'text')
              .map((b) => b.text)
              .join('')
            if (final) {
              text = final
              onText(text)
            }
          }
          if (evt?.type === 'turn/end') {
            if (evt.data?.reason?.kind === 'completed' && text) resolve()
            else reject(Error('模型未返回有效内容'))
          }
        }
        this.listeners.set(streamId, receive)
        follow()
      })
    } catch (error) {
      if (submitted && !this.closed) await this.call('cancel', { sessionId }).catch(() => this.dispose())
      throw error
    } finally {
      this.tools.delete(sessionId)
      this.listeners.delete(streamId)
      if (this.socket?.readyState === 1) this.socket.send(JSON.stringify({ type: 'cancel', streamId }))
    }
  }
  dispose() {
    if (this.closed) return
    this.closed = true
    this.abort.abort()
    this.pending.forEach((c) => c.abort())
    this.socket?.close()
    this.child?.kill()
    this.listeners.clear()
    this.disconnected()
  }
}
