import {
  lstatSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  linkSync,
  unlinkSync,
  renameSync,
  mkdirSync,
} from 'node:fs'
import { join, dirname, resolve, relative, sep } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

const limit = 128 * 1024
export class FileError extends Error {}
function deny(message: string): never {
  throw new FileError(message)
}
const hash = (v: Buffer) => createHash('sha256').update(v).digest('hex')

export function inspect(root: string, path: string) {
  if (!root) deny('请先选择项目目录')
  const parts = path.split(/[\\/]/)
  if (
    parts.length > 64 ||
    parts.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        /[<>:"|?*\x00-\x1f]|[ .]$/.test(part) ||
        /^(con|prn|aux|nul|com[0-9]|lpt[0-9])($|\.)/i.test(part) ||
        /^(\.git|\.ssh|\.aws|\.env(\..*)?|\.npmrc|\.gnupg|id_rsa|id_ed25519)$/i.test(part) ||
        /\.(pem|pfx|key)$/i.test(part),
    )
  )
    deny('拒绝不安全的相对路径或敏感文件')
  const base = resolve(root)
  const identity: string[] = []
  const check = (file: string, dir: boolean) => {
    const st = lstatSync(file, { throwIfNoEntry: false, bigint: true })
    if (!st) return false
    if (
      st.isSymbolicLink() ||
      relative(file, realpathSync.native(file)) !== '' ||
      (dir ? !st.isDirectory() : !st.isFile() || st.nlink !== 1n)
    )
      deny('目标必须是工作区内的普通文件，不能经过链接')
    identity.push(st.dev + ':' + st.ino)
    if (!dir && st.size > BigInt(limit)) deny('仅支持 128 KiB 以内的 UTF-8 文本')
    return true
  }
  if (!check(base, true)) deny('工作区不存在')
  let file = base
  for (const [index, part] of parts.entries()) {
    file = join(file, part)
    if (!file.startsWith(base.endsWith(sep) ? base : base + sep)) deny('路径超出工作区')
    const dir = index !== parts.length - 1
    if (!check(file, dir))
      return { file: join(base, ...parts), token: identity.join('/') + '-missing', text: undefined }
  }
  const bytes = readFileSync(file)
  if (bytes.includes(0) || bytes.length > limit) deny('不支持二进制或超大文件')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    deny('无法读取非 UTF-8 文本')
  }
  return { file, token: identity.join('/') + '-' + hash(bytes), text }
}

export function validateText(content: string) {
  if (Buffer.byteLength(content) > limit || content.includes('\0')) deny('仅允许写入 128 KiB 以内的文本')
}
export function commit(root: string, path: string, expected: string, content: string) {
  validateText(content)
  const checked = inspect(root, path)
  if (checked.token !== expected) deny('路径或原文件已变化，请重新发起审批')
  const dir = dirname(checked.file)
  mkdirSync(dir, { recursive: true })
  const current = inspect(root, path)
  if (current.text !== checked.text) deny('文件已变化，取消写入')
  const temp = join(dir, '.vythra-' + randomUUID() + '.tmp')
  writeFileSync(temp, content, { flag: 'wx', mode: 0o600, flush: true })
  try {
    if (inspect(root, path).token !== current.token) deny('目标已更改')
    if (current.text === undefined) linkSync(temp, current.file)
    else {
      renameSync(temp, current.file)
      return
    }
  } finally {
    try {
      unlinkSync(temp)
    } catch {
      /* rename consumes the temporary file */
    }
  }
}
