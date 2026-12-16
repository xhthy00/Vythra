import { DatabaseSync } from 'node:sqlite'
import type { Session, Turn } from '../shared/cowork'

export class SqliteStore {
  readonly db: DatabaseSync
  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;`)
    const version = this.db.prepare('PRAGMA user_version').get()?.user_version
    if (version !== 0 && version !== 1 && version !== 2 && version !== 3 && version !== 4)
      throw Error('数据库版本高于当前应用，请升级 Vythra')
    if (!version)
      this.transaction(() =>
        this.db.exec(`
      CREATE TABLE providers(id TEXT PRIMARY KEY,name TEXT NOT NULL,baseURL TEXT NOT NULL,model TEXT NOT NULL,secret BLOB,active INTEGER NOT NULL DEFAULT 0);
      CREATE UNIQUE INDEX active_provider ON providers(active) WHERE active=1;
      CREATE TABLE sessions(id TEXT PRIMARY KEY,workspace TEXT NOT NULL,providerId TEXT NOT NULL,model TEXT NOT NULL,version INTEGER NOT NULL,updated INTEGER NOT NULL);
      CREATE TABLE turns(id TEXT PRIMARY KEY,sessionId TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,ordinal INTEGER NOT NULL,prompt TEXT NOT NULL,phase TEXT NOT NULL,text TEXT NOT NULL,UNIQUE(sessionId,ordinal));
      CREATE TABLE runtime_bindings(sessionId TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,nativeId TEXT UNIQUE NOT NULL);
      PRAGMA user_version=1;
    `),
      )
    if (version === 0 || version === 1)
      this.transaction(() =>
        this.db.exec(`
      ALTER TABLE turns ADD COLUMN writable INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE turns ADD COLUMN steps TEXT NOT NULL DEFAULT '[]';
      CREATE TABLE activity(id INTEGER PRIMARY KEY, time INTEGER, session_id TEXT, turn_id TEXT, kind TEXT);
      PRAGMA user_version=2;
    `),
      )
    if (version !== 3 && version !== 4)
      this.transaction(() =>
        this.db.exec(`
      CREATE TABLE agents(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE);
      INSERT INTO agents VALUES('default','默认助手');
      ALTER TABLE sessions ADD COLUMN agentId TEXT NOT NULL DEFAULT 'default';
      CREATE TABLE skills(agent TEXT REFERENCES agents ON DELETE CASCADE,id TEXT,name TEXT,source TEXT,body TEXT,enabled INTEGER DEFAULT 0,PRIMARY KEY(agent,id));
      CREATE TABLE servers(id TEXT PRIMARY KEY,agent TEXT REFERENCES agents ON DELETE CASCADE,url TEXT,secret BLOB,tools TEXT DEFAULT '[]',error TEXT DEFAULT '',UNIQUE(agent,url));
      PRAGMA user_version=3;
    `),
      )
    if (version !== 4)
      this.transaction(() =>
        this.db.exec(`
ALTER TABLE sessions ADD COLUMN title TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN trashed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agents ADD COLUMN providerId TEXT NOT NULL DEFAULT '';
ALTER TABLE agents ADD COLUMN avatar TEXT NOT NULL DEFAULT '助手';
PRAGMA user_version=4;`),
      )
    // Never replay an uncertain request after a crash.
    this.transaction(() =>
      this.db.exec(`
      UPDATE sessions SET version=version+1 WHERE id IN (SELECT sessionId FROM turns WHERE phase IN ('running','approval','reconnecting'));
      UPDATE turns SET phase='failed',text=text||char(10)||'上次运行已中断，未自动重发。' WHERE phase IN ('running','approval','reconnecting');
    `),
    )
  }
  transaction(fn: () => void) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      fn()
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  sessions(): Session[] {
    const rows = this.db
      .prepare(
        'SELECT title,pinned,trashed,updated,agentId,id,workspace,providerId,model,version FROM sessions ORDER BY updated,rowid',
      )
      .all()
    const history = this.db.prepare(
      'SELECT id,prompt,phase,text,writable,steps FROM turns WHERE sessionId=? ORDER BY ordinal',
    )
    return rows.map(
      (row) =>
        ({
          ...row,
          pinned: !!row.pinned,
          trashed: !!row.trashed,
          turns: history.all(row.id).map(({ steps, writable, ...t }) => ({
            ...t,
            write: !!writable,
            steps: JSON.parse(String(steps)).map((step: NonNullable<Turn['steps']>[number]) =>
              ['pending', 'committing'].includes(step.state)
                ? { ...step, state: 'interrupted', note: '任务已中断，请核对磁盘内容' }
                : step,
            ),
          })) as unknown as Turn[],
        }) as Session,
    )
  }
  save(session: Session) {
    const t = session.turns.at(-1)!
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,updated=excluded.updated,title=excluded.title,pinned=excluded.pinned,trashed=excluded.trashed`,
        )
        .run(
          session.id,
          session.workspace,
          session.providerId!,
          session.model!,
          session.version,
          session.updated ?? Date.now(),
          session.agentId ?? 'default',
          session.title ?? '',
          Number(!!session.pinned),
          Number(!!session.trashed),
        )
      this.db
        .prepare(
          `INSERT INTO turns VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET phase=excluded.phase,text=excluded.text,steps=excluded.steps`,
        )
        .run(
          t.id,
          session.id,
          session.turns.length,
          t.prompt,
          t.phase,
          t.text,
          Number(!!t.write),
          JSON.stringify(t.steps ?? []),
        )
    })
  }
  log(session: Session, kind: string) {
    this.db
      .prepare('INSERT INTO activity(time,session_id,turn_id,kind) VALUES(?,?,?,?)')
      .run(Date.now(), session.id, session.turns.at(-1)!.id, kind)
  }
  binding(id: string) {
    return this.db.prepare('SELECT nativeId FROM runtime_bindings WHERE sessionId=?').get(id)
      ?.nativeId as string | undefined
  }
  bind(id: string, nativeId: string) {
    this.db.prepare('INSERT INTO runtime_bindings VALUES(?,?)').run(id, nativeId)
  }
  close() {
    this.db.close()
  }
  hasTurn(id: string) {
    return !!this.db.prepare('SELECT 1 FROM turns WHERE id=?').get(id)
  }
}
