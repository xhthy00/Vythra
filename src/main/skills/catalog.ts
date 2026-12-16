import { basename, dirname, join } from 'node:path'
import { readdirSync, readFileSync, lstatSync, existsSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'

export class Catalog {
  constructor(
    private db: DatabaseSync,
    private root: string,
  ) {}
  install(agent: string, path: string, bundled = false) {
    const stat = lstatSync(path)
    if (basename(path).toLowerCase() !== 'skill.md' || !stat.isFile() || stat.size > 32768)
      throw Error('请选择不超过 32 KB 的 SKILL.md')
    const body = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path)).trim()
    if (!body || body.length > 8000 || body.includes('\0'))
      throw Error('技能须为 1 到 8000 字符的 UTF-8 文本')
    const name = (body.match(/^name:\s*(.+)$/m)?.[1] || basename(dirname(path))).slice(0, 80)
    const id =
      (bundled ? 'builtin:' : 'local:') +
      createHash('sha256')
        .update(bundled ? basename(dirname(path)) : path)
        .digest('hex')
    this.db
      .prepare(
        `INSERT INTO skills(agent,id,name,source,body) VALUES(?,?,?,?,?)
ON CONFLICT(agent,id) DO UPDATE SET name=excluded.name,body=excluded.body,enabled=0 WHERE body<>excluded.body`,
      )
      .run(agent, id, name, bundled ? '内置' : path, body)
  }
  discover(agent: string) {
    if (!existsSync(this.root)) return
    for (const dir of readdirSync(this.root, { withFileTypes: true })) {
      if (dir.isDirectory())
        try {
          this.install(agent, join(this.root, dir.name, 'SKILL.md'), true)
        } catch {
          console.warn('跳过无效内置技能', dir.name)
        }
    }
  }
}
