import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { SemanticRequest, SemanticView } from '../../../shared/dshEngine/semantic';
import { DataSemanticHost, discoverDatasets, readConfig, validateConfig, SemanticError, type Config, type SemanticSnapshot } from './dataSemantic';
import type { DshBootstrap } from './dshBootstrap';

interface Entry {
  sealed?: string;
  id: string; name: string; model: string; version: string; gateway: boolean; file: string; pin: string;
}
interface Settings {
  datasets: Entry[];
  selections: Record<string, string>;
  locks: Record<string, string>;
  tasks: Record<string, { dataset: string; pin: string }>;
}
type Deps = {
  root: string;
  owner(): string | null;
  allowed(id: string): boolean;
  session(id: string): { agentId: string; scheduledTaskId?: string | null; imPlatform?: string | null } | null;
  bootstrap(): DshBootstrap;
  pick?(): Promise<string | undefined>;
  cipher?: { isEncryptionAvailable(): boolean; getSelectedStorageBackend?(): string;
    encryptString(value: string): Buffer; decryptString(value: Buffer): string };
  save(): Promise<string | undefined>;
};
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function configPin(file: string) {
  try {
    return hash(readFileSync(file, 'utf8'));
  } catch {
    throw new SemanticError('无法读取连接配置，请检查文件位置和访问权限');
  }
}
const taskPin = (task: { agentId?: string | null; payload: unknown; delivery: unknown; schedule: unknown; sessionTarget: string }) =>
  hash([task.agentId, task.payload, task.delivery, task.schedule, task.sessionTarget]);

export async function workbook(snapshot: SemanticSnapshot) {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([snapshot.columns, ...snapshot.rows]);
  sheet['!cols'] = snapshot.columns.map(() => ({ wch: 24 }));
  sheet['!autofilter'] = { ref: sheet['!ref']! };
  XLSX.utils.book_append_sheet(book, sheet, '查询结果');
  const metadata = XLSX.utils.aoa_to_sheet([
    ['项目', '内容'], ['数据集', snapshot.dataset], ['版本 SHA-256', snapshot.version],
    ['结果 ID', snapshot.id], ['查询时间 UTC', snapshot.time], ['结果范围', snapshot.truncated ? '部分结果，已截断' : '完整结果'],
    ...snapshot.details.map((d, i) => [i === 0 ? '规划请求' : i === 1 ? '执行请求' : '口径或条件', d]),
  ]);
  metadata['!cols'] = [{ wch: 20 }, { wch: 92 }];
  XLSX.utils.book_append_sheet(book, metadata, '口径与来源');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer;
}

export interface SemanticSelection {
  config?(): Config;
  file: string;
  check(): void;
}
let workspace: SemanticWorkspace | undefined;
export function installSemanticWorkspace(deps: Deps) {
  workspace = new SemanticWorkspace(deps);
  return workspace;
}
export function semanticSelection(session: string, agent: string, task?: string | null) {
  return workspace?.selection(session, agent, task);
}
/** Records why a turn continued without business data; pass no message to clear it. */
export function semanticIssue(session: string, message?: string) {
  workspace?.issue(session, message);
}

export class SemanticWorkspace {
  private cache?: { key: string; state: Settings };
  private readonly issues = new Map<string, string>();
  constructor(private readonly deps: Deps) {}

  issue(session: string, message?: string) {
    const owner = this.deps.owner();
    if (!owner) return;
    const key = hash(owner) + ':' + session;
    if (message) this.issues.set(key, message);
    else this.issues.delete(key);
  }

  private load(owner: string) {
    const key = join(this.deps.root, hash(owner) + '.json');
    if (key !== this.cache?.key) {
      const state: Settings = existsSync(key) ? JSON.parse(readFileSync(key, 'utf8'))
        : { datasets: [], selections: {}, locks: {}, tasks: {} };
      this.cache = { key, state };
    }
    return this.cache.state;
  }

  private commit(state: Settings) {
    if (!this.cache || state !== this.cache.state) throw new SemanticError('账户已切换');
    mkdirSync(this.deps.root, { recursive: true });
    const file = this.cache.key;
    const temp = file + '.' + randomUUID();
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
    renameSync(temp, file);
  }

  selection(session: string, agent: string, task?: string | null, readOnly = false): SemanticSelection | undefined {
    const owner = this.deps.owner();
    if (!owner) return;
    // Only the turn binder knows the full session; refuse anything it would never bind.
    const info = this.deps.session(session);
    if (!info || info.imPlatform) return;
    const state = this.load(owner);
    const key = 'session:' + session;
    const job = task ? state.tasks['task:' + task] : undefined;
    const selected = () => task ? state.tasks['task:' + task]?.dataset : state.selections[key] ?? state.selections['agent:' + agent];
    const entry = state.datasets.find(d => d.id === selected());
    if (!entry) return;
    const check = () => {
      if (this.deps.owner() !== owner || !this.deps.allowed(session) || selected() !== entry.id ||
          this.cache?.state !== state || !state.datasets.includes(entry)) throw new SemanticError('数据集授权已变更');
      if (task) {
        const current = this.deps.bootstrap().scheduler.getTask(task);
        if (!current || !job || job.pin !== taskPin(current) || current.delivery.mode !== 'none' ||
            current.sessionTarget !== 'isolated' || (current.agentId || 'main') !== agent) {
          throw new SemanticError('定时任务已变更，请重新授权数据集');
        }
      }
      if (!entry.sealed && configPin(entry.file) !== entry.pin) throw new SemanticError('连接配置已变更，请在业务数据中重新添加连接');
    };
    check();
    if (state.locks[key] && state.locks[key] !== entry.id) throw new SemanticError('该会话已绑定其他数据集，请新开会话');
    if (!readOnly && !state.locks[key]) {
      state.locks[key] = entry.id;
      if (!task) state.selections[key] = entry.id;
      this.commit(state);
    }
    return { file: entry.file, check, config: entry.sealed ? () => { check(); return this.open(entry, owner); } : undefined };
  }

  private open(entry: Entry, owner: string): Config {
    try {
      const data = JSON.parse(this.deps.cipher!.decryptString(Buffer.from(entry.sealed!, 'base64')));
      if (data.owner !== owner || data.id !== entry.id || hash(data.config) !== entry.pin) throw new Error();
      return validateConfig(data.config);
    } catch {
      throw new SemanticError('无法解密业务数据连接，请重新配置');
    }
  }

  async invoke(req: SemanticRequest): Promise<SemanticView> {
    if (!req || typeof req !== 'object' || typeof req.action !== 'string' || typeof req.agent !== 'string'
      || req.agent.length > 128 || ![req.session, req.dataset, req.task, req.resultId]
        .every(value => value === undefined || typeof value === 'string')) {
      throw new SemanticError('业务数据请求无效');
    }
    const owner = this.deps.owner();
    const sid = req.session;
    const verify = () => {
      if (!owner || owner !== this.deps.owner() || (sid && !this.deps.allowed(sid))) throw new SemanticError('当前账户无权访问会话');
    };
    verify();
    const session = sid ? this.deps.session(sid) : null;
    if (sid && (!session || session.imPlatform)) throw new SemanticError('该会话不支持业务数据');
    const agent = session?.agentId || req.agent || 'main';
    const state = this.load(owner!);
    const key = sid ? 'session:' + sid : 'agent:' + agent;
    const selected = () => session?.scheduledTaskId ? state.tasks['task:' + session.scheduledTaskId]?.dataset
      : state.selections[key] ?? state.selections['agent:' + agent];
    const getEntry = (id?: string) => state.datasets.find(d => d.id === id);
    const response: SemanticView = {};
    const entry = getEntry(req.dataset);
    const inspect = async (file: string, config?: Config) => {
      const host = new DataSemanticHost();
      try {
        const grant = await host.bind('probe', file, undefined, config);
        return await host.dispatch({ sessionId: 'probe', grant, tool: 'semantic_discover' }, new AbortController().signal);
      } finally { host.revoke(); }
    };
    if (req.action === 'discover' || req.action === 'configure') {
      if (!req.connection || typeof req.connection.gateway !== 'boolean') throw new SemanticError('请填写连接信息');
      const { url, token, gateway } = req.connection;
      if (req.action === 'discover') {
        response.options = await discoverDatasets({ url, token, gateway });
      } else {
        const cipher = this.deps.cipher;
        if (!cipher?.isEncryptionAvailable() || (process.platform === 'linux' && cipher.getSelectedStorageBackend?.() === 'basic_text'))
          throw new SemanticError('系统密钥存储不可用，无法安全保存连接');
        if (!req.option || (gateway && !req.option.policy)) throw new SemanticError('请选择可用数据集');
        const { bundle_id, manifest_hash, model, policy, scope, binding_id } = req.option;
        if (!gateway && scope !== 'bundle') throw new SemanticError('请重新获取可用语义模型');
        const config = validateConfig({ url, token, gateway, bundle_id, manifest_hash, model, scope,
          ...(gateway ? { policy } : { binding_id }) });
        const id = randomUUID();
        const file = 'managed:' + id;
        response.catalog = await inspect(file, config) as SemanticView['catalog'];
        verify();
        const pin = hash(config);
        const name = req.name?.trim().slice(0, 60) || bundle_id;
        const existing = state.datasets.find(d => d.sealed && d.pin === pin);
        const saved = existing ? { ...existing, name } : { id, file, pin, model, version: manifest_hash, gateway, name,
          sealed: cipher.encryptString(JSON.stringify({ owner, id, config })).toString('base64') };
        const before = state.datasets;
        state.datasets = existing ? before.map(d => d === existing ? saved : d) : [...before, saved];
        try { this.commit(state); } catch (error) { state.datasets = before; throw error; }
        response.saved = true;
      }
    } else if (req.action === 'import' && this.deps.pick) {
      const file = await this.deps.pick();
      verify();
      if (file) {
        const pin = configPin(file);
        const config = await readConfig(file);
        response.catalog = await inspect(file) as SemanticView['catalog'];
        verify();
        if (pin !== configPin(file)) throw new SemanticError('连接文件已更改');
        let found = state.datasets.find(d => d.pin === pin && d.file === file);
        if (!found) {
          found = { file, pin, id: randomUUID(), name: typeof config.name === 'string' ? config.name.slice(0, 60) : config.bundle_id,
            model: config.model, version: config.manifest_hash, gateway: !!config.gateway };
          state.datasets.push(found);
          this.commit(state);
        }
      }
    } else if (req.action === 'inspect' && entry) {
      if (!entry.sealed && entry.pin !== configPin(entry.file)) throw new SemanticError('连接配置已变更，请重新配置');
      response.catalog = await inspect(entry.file, entry.sealed ? this.open(entry, owner!) : undefined) as SemanticView['catalog'];
    } else if (req.action === 'select') {
      if (session?.scheduledTaskId || (req.dataset && !entry)) throw new SemanticError('无法更改此绑定');
      if (entry && state.locks[key] && state.locks[key] !== entry.id) throw new SemanticError('请新开会话再切换数据集');
      state.selections[key] = entry?.id ?? '';
      if (sid) this.issues.delete(hash(owner!) + ':' + sid);
      this.commit(state);
      if (sid) {
        const { runtimeAdapter, hostManager } = this.deps.bootstrap();
        const native = runtimeAdapter.resolveExistingDshSessionId(sid);
        if (native && hostManager.isReady()) await hostManager.bindSemanticSession(native, false);
      }
    } else if (req.action === 'forget' && entry) {
      state.datasets = state.datasets.filter(d => d !== entry);
      for (const k of Object.keys(state.selections)) if (state.selections[k] === entry.id) state.selections[k] = '';
      for (const k of Object.keys(state.tasks)) if (state.tasks[k].dataset === entry.id) delete state.tasks[k];
      this.commit(state);
    } else if (req.action === 'task' && req.task) {
      const job = this.deps.bootstrap().scheduler.getTask(req.task);
      if (!job || job.delivery.mode !== 'none' || job.sessionTarget !== 'isolated' || (job.agentId || 'main') !== agent)
        throw new SemanticError('仅支持当前智能体的本地独立任务');
      if (entry) state.tasks['task:' + job.id] = { dataset: entry.id, pin: taskPin(job) };
      else delete state.tasks['task:' + job.id];
      this.commit(state);
    } else if ((req.action === 'result' || req.action === 'export') && sid) {
      const selection = this.selection(sid, agent, session?.scheduledTaskId, true);
      const { runtimeAdapter, hostManager } = this.deps.bootstrap();
      const native = runtimeAdapter.resolveExistingDshSessionId(sid);
      const fetchResult = () => native && selection ? hostManager.semanticSnapshot(native, selection.file) : null;
      const snapshot = await fetchResult();
      selection?.check();
      if (req.action === 'export') {
        if (!snapshot || snapshot.id !== req.resultId) throw new SemanticError('结果已更新或过期，请重新查看');
        const target = await this.deps.save();
        if (target) {
          const bytes = await workbook(snapshot);
          if (await fetchResult() !== snapshot) throw new SemanticError('导出前结果已更新，请刷新');
          verify();
          selection?.check();
          writeFileSync(target, bytes, { mode: 0o600, flag: 'wx' });
          response.saved = true;
        }
      }
      response.snapshot = snapshot;
    }
    verify();
    response.selected = selected();
    const configured = getEntry(response.selected);
    if (req.action === 'list' && configured?.sealed && !configured.gateway) {
      try {
        const config = this.open(configured, owner!);
        response.executionConfigured = !!(config.binding_id || config.source_id);
      } catch { /* No assertion about execution when the saved configuration is unavailable. */ }
    }
    response.locked = state.locks[key];
    if (sid) response.issue = this.issues.get(hash(owner!) + ':' + sid);
    response.datasets = state.datasets.map(({ id, name, model, version, gateway }) => ({ id, name, model, version, gateway }));
    if (req.action !== 'list' || req.task === 'show') {
      response.tasks = this.deps.bootstrap().scheduler.listTasks()
        .filter(t => (t.agentId || 'main') === agent && t.delivery.mode === 'none' && t.sessionTarget === 'isolated')
        .map(t => ({ id: t.id, name: t.name, dataset: state.tasks['task:' + t.id]?.dataset }));
    }
    return response;
  }
}
