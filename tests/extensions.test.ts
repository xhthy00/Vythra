import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, it, expect, afterEach, vi } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Extensions } from '../src/main/extensions'
import { SqliteStore } from '../src/main/sqliteStore'
import { endpoint, McpClient } from '../src/main/mcp/client'
import { extensionRequest, type ExtensionRequest } from '../src/shared/extensions'

const temp = mkdtempSync(join(tmpdir(), 'vy-ext-'))
const a = join(temp, 'a'),
  b = join(temp, 'b')
mkdirSync(a)
mkdirSync(b)
const db = new SqliteStore(':memory:')
const ext = new Extensions(
  db,
  { open: () => '', seal: () => Buffer.alloc(0) },
  temp,
  join(temp, 'missing'),
)
const manage = (action: ExtensionRequest['action'], workspace = a, file?: string) =>
  ext.manage({ agent: 'default', workspace, action }, file)
afterEach(() => vi.unstubAllGlobals())
afterAll(() => {
  db.close()
  rmSync(temp, { recursive: true, force: true })
})
describe('extensions', () => {
  it('migrates a P2 session without dropping its DSH binding', () => {
    const file = join(temp, 'v2.sqlite')
    const old = new DatabaseSync(file)
    old.exec(`CREATE TABLE sessions(id TEXT PRIMARY KEY,workspace TEXT,providerId TEXT,model TEXT,version INTEGER,updated INTEGER);
CREATE TABLE turns(id TEXT PRIMARY KEY, sessionId TEXT, ordinal INTEGER, prompt TEXT,phase TEXT,text TEXT,writable INTEGER,steps TEXT);
CREATE TABLE runtime_bindings(sessionId TEXT,nativeId TEXT);
INSERT INTO sessions VALUES('s','','p','m',1,0);
INSERT INTO turns VALUES('t','s',0,'prompt','completed','answer',0,'[]');
INSERT INTO runtime_bindings VALUES('s','native');
PRAGMA user_version=2;`)
    old.close()
    const upgraded = new SqliteStore(file)
    expect(upgraded.sessions()[0]).toMatchObject({ agentId: 'default', turns: [{ text: 'answer' }] })
    expect(upgraded.binding('s')).toBe('native')
    upgraded.close()
  })
  it('isolates profiles and clears project notes independently', async () => {
    const profile = {
      type: 'profile',
      name: 'default',
      instructions: 'role',
      memory: 'shared',
      project: 'first',
    } as const
    await manage(profile)
    await manage({ ...profile, project: 'second' }, b)
    expect(ext.prompt('default', a, 'task')).toContain('first')
    expect(ext.prompt('default', b, 'task')).not.toContain('first')
    const other = await manage({ type: 'create', name: 'other' })
    expect(ext.prompt(other.agent, a, 'task')).toBe('task')
    await manage({ ...profile, project: '' })
    expect(ext.prompt('default', a, 'task')).not.toContain('first')
    expect(ext.prompt('default', b, 'task')).toContain('second')
    expect(
      extensionRequest.safeParse({ agent: '../', workspace: '', action: { type: 'list' } }).success,
    ).toBe(false)
  })
  it('requires fresh consent for changed skill text', async () => {
    const file = join(a, 'SKILL.md')
    writeFileSync(file, 'skill one')
    const {
      skills: [skill],
    } = await manage({ type: 'import' }, a, file)
    expect(skill.enabled).toBe(false)
    await manage({ type: 'skill', id: skill.id, enabled: true })
    expect(ext.prompt('default', a, 'task')).toContain('skill one')
    writeFileSync(file, 'skill two')
    expect((await manage({ type: 'import' }, a, file)).skills[0].enabled).toBe(false)
    expect(ext.prompt('default', a, 'task')).not.toContain('skill two')
    expect((await manage({ type: 'uninstall', id: skill.id })).skills).toHaveLength(0)
  })
  it('restricts one request to an enabled skill and rejects stale choices', async () => {
    const ids: string[] = []
    for (const dir of [a, b]) {
      const file = join(dir, 'SKILL.md')
      writeFileSync(file, dir === a ? 'alpha-only' : 'beta-only')
      const skill = (await manage({ type: 'import' }, dir, file)).skills.find((s) => s.source === file)!
      ids.push(skill.id)
      await manage({ type: 'skill', id: skill.id, enabled: true })
    }
    expect(ext.prompt('default', a, 'task', ids[0])).not.toContain('beta-only')
    expect(ext.prompt('default', a, 'task')).toContain('beta-only')
    for (const id of ids) await manage({ type: 'uninstall', id })
    expect(() => ext.prompt('default', a, 'task', ids[0])).toThrow()
  })
  it('rolls back bulk grants when the tool selection exceeds the context budget', async () => {
    const id = crypto.randomUUID()
    const tools = ['first', 'second'].map((name) => ({
      name,
      id: crypto.randomUUID(),
      description: 'x'.repeat(8100),
      enabled: false,
    }))
    db.db
      .prepare('INSERT INTO servers(id,agent,url,tools) VALUES(?,?,?,?)')
      .run(id, 'default', 'https://example.org', JSON.stringify(tools))
    await expect(
      manage({ type: 'tools', id, tools: tools.map((t) => t.id), enabled: true }),
    ).rejects.toThrow(/16000/)
    expect(ext.authorize('default', tools[0].id)).toBeUndefined()
    await manage({ type: 'disconnect', id })
  })
  it('rejects credentials in URLs and remote cleartext', () => {
    for (const url of [
      'http://example.org',
      'https://user:key@example.org',
      'https://example.org/?token=t',
      'file:///tmp',
    ])
      expect(() => endpoint(url)).toThrow()
  })
  it('reads SSE, follows cursors and carries MCP session headers', async () => {
    let pages = 0
    vi.stubGlobal('fetch', async (_: string, opts: RequestInit) => {
      const { method, id, params } = JSON.parse(String(opts.body))
      if (method === 'initialize')
        return Response.json(
          { jsonrpc: '2.0', id, result: { protocolVersion: '2025-06-18' } },
          { headers: { 'mcp-session-id': 'sid' } },
        )
      expect(new Headers(opts.headers).get('mcp-session-id')).toBe('sid')
      if (!id) return new Response(null, { status: 202 })
      pages++
      const result = {
        tools: [{ name: 'tool' + pages, inputSchema: { type: 'object' } }],
        nextCursor: params.cursor ? undefined : 'more',
      }
      return new Response('data: ' + JSON.stringify({ id, result, jsonrpc: '2.0' }) + '\r\n\r\n', {
        headers: { 'content-type': 'text/event-stream' },
      })
    })
    const client = new McpClient('https://example.org', '', AbortSignal.timeout(2000))
    expect((await client.list()).map((t) => t.name)).toEqual(['tool1', 'tool2'])
  })
})
