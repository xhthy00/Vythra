import { z } from 'zod'
import type { Draft, Model, Preferences } from '../shared/cowork'
import type { SqliteStore } from './sqliteStore'

const id = z.uuid()
const value = z.strictObject({
  id: z.union([id, z.literal('')]),
  name: z.string().trim().min(1).max(80),
  model: z
    .string()
    .trim()
    .regex(/^[\w./:@+-]{1,180}$/),
  baseURL: z
    .string()
    .trim()
    .max(512)
    .transform((raw, ctx) => {
      try {
        const url = new URL(raw)
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
        if (
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash &&
          (url.protocol === 'https:' || (local && url.protocol === 'http:'))
        )
          return url.href.replace(/\/+$/, '')
      } catch {}
      ctx.addIssue({ code: 'custom', message: '请填写 HTTPS 服务地址或本机 HTTP 地址' })
      return z.NEVER
    }),
  key: z
    .string()
    .trim()
    .max(4096)
    .regex(/^[\x21-\x7e]*$/)
    .optional(),
})
const action = z.union([
  z.strictObject({ type: z.literal('list') }),
  z.strictObject({ type: z.literal('activate'), id }),
  z.strictObject({ type: z.literal('remove'), id }),
  z.strictObject({ type: z.literal('test'), value }),
  z.strictObject({ type: z.literal('save'), value }),
])

export interface Vault {
  seal(key: string): Buffer
  open(data: Buffer): string
}
export type Route = Pick<Model, 'id' | 'model' | 'baseURL'> & { key: string }

export class Providers {
  constructor(
    private store: SqliteStore,
    private vault: Vault,
    private installed: () => boolean,
  ) {}
  get db() {
    return this.store.db
  }
  list(): Preferences {
    const rows = this.db
      .prepare('SELECT id,name,baseURL,model,secret IS NOT NULL AS hasKey FROM providers ORDER BY rowid')
      .all()
    return {
      models: rows.map((r) => ({ ...r, hasKey: Boolean(r.hasKey) }) as Model),
      active: String(this.db.prepare('SELECT id FROM providers WHERE active=1').get()?.id ?? ''),
      installed: this.installed(),
    }
  }
  private resolve(input: Draft): Route {
    const record = this.db.prepare('SELECT * FROM providers WHERE id=?').get(input.id)
    if (input.id && !record) throw Error('配置不存在')
    if (record && (record.baseURL !== input.baseURL || record.model !== input.model))
      throw Error('服务地址和模型已绑定，请新建配置')
    const key =
      input.key || (record?.secret ? this.vault.open(Buffer.from(record.secret as Uint8Array)) : '')
    if (!key && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(input.baseURL).hostname))
      throw Error('请填写 API Key')
    return { id: input.id, baseURL: input.baseURL, model: input.model, key }
  }
  route(id?: string) {
    const prefs = this.list()
    const item = prefs.models.find((m) => m.id === (id ?? prefs.active))
    if (!item) throw Error(id ? '此会话的模型配置已删除，请新建会话' : '请先在设置中配置模型')
    return this.resolve(item)
  }
  async manage(raw: unknown, reset: (id: string) => void): Promise<Preferences> {
    const parsed = action.safeParse(raw)
    if (!parsed.success)
      throw Error('请检查配置名称、模型 ID、API Key 和服务地址（仅 HTTPS 或本机 HTTP）')
    const cmd = parsed.data
    if (cmd.type === 'save' || cmd.type === 'test') {
      const route = this.resolve(cmd.value)
      if (cmd.type === 'test') {
        const res = await fetch(route.baseURL + '/chat/completions', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(20000),
          headers: {
            'Content-Type': 'application/json',
            ...(route.key ? { Authorization: 'Bearer ' + route.key } : {}),
          },
          body: JSON.stringify({
            model: route.model,
            messages: [{ role: 'user', content: 'Reply OK' }],
            max_tokens: 8,
            stream: false,
          }),
        }).catch(() => {
          throw Error('无法连接模型服务，请检查地址和网络')
        })
        if (!res.ok) {
          await res.body?.cancel()
          throw Error('模型服务返回 HTTP ' + res.status)
        }
        const result = (await res.json().catch(() => null)) as { choices?: unknown[] } | null
        if (!result?.choices?.length) throw Error('响应不符合 Chat Completions 格式')
      } else {
        const secret = route.key ? this.vault.seal(route.key) : null
        if (route.id) reset(route.id)
        this.store.transaction(() => {
          this.db.exec('UPDATE providers SET active=0')
          this.db
            .prepare(
              `INSERT INTO providers VALUES(?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET name=excluded.name,secret=excluded.secret,active=1`,
            )
            .run(route.id || crypto.randomUUID(), cmd.value.name, route.baseURL, route.model, secret)
        })
      }
    } else if (cmd.type === 'activate') {
      this.store.transaction(() => {
        this.db.exec('UPDATE providers SET active=0')
        if (!this.db.prepare('UPDATE providers SET active=1 WHERE id=?').run(cmd.id).changes)
          throw Error('模型不存在')
      })
    } else if (cmd.type === 'remove') {
      reset(cmd.id)
      this.db.prepare('DELETE FROM providers WHERE id=?').run(cmd.id)
    }
    return this.list()
  }
}
