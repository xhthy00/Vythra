import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { DataSemanticHost, SemanticError } from './dataSemantic';
import type { DshBootstrap } from './dshBootstrap';
import { installSemanticWorkspace, semanticIssue, semanticSelection, workbook } from './semanticWorkspace';

const version = { bundle_id: 'edu', manifest_hash: 'a'.repeat(64) };
const publication = { ...version, binding_id: 'b'.repeat(32) };
const source = {
  object: 'scores',
  grain: ['record'],
  dimensions: [
    { id: 'exam', label: '考试', description: '', fields: ['exam'], labels: ['exam'], parents: [], identity_scope: 'global' },
    { id: 'school', label: '学校', description: '', fields: ['school'], labels: ['school'], parents: [], identity_scope: 'global' },
  ],
  measures: [
    { id: 'valid.avg', label: '均分', description: '有效成绩均分', field: 'score', operation: 'avg', population: 'valid', required_dimensions: ['exam'] },
    { id: 'valid.count', label: '有效人数', description: '', field: 'score', operation: 'count', population: 'valid', required_dimensions: ['exam'] },
  ],
  capabilities: [{ id: 'ranking', measures: ['valid.avg'], operations: ['rank'] }],
};
const signal = new AbortController().signal;
const v2Catalog = {
  catalog: 'v2', model: 'scores', grain: source.grain, executionConfigured: true,
  dimensions: source.dimensions.map(({ id, label, parents, description }) => ({ id, label, parents, description })),
  measures: source.measures.map(({ id, label, description, population, required_dimensions, operation }) =>
    ({ id, label, description, population, required_dimensions, operation })),
  capabilities: source.capabilities,
};

// A stand-in for the independent DataSemantic service: catalog, planning and read-only execution.
const service = vi.fn<typeof fetch>(async (input, init) => {
  const url = new URL(String(input));
  if (url.pathname === '/api/v1/discover') {
    return Response.json({ ok: true, ...version, result: v2Catalog });
  }
  const path = url.pathname.replace('/internal/v1', '');
  if (path === '/bundles') return Response.json({ bundles: [publication] });
  if (path.endsWith('/semantic-catalog')) {
    return Response.json({ ...version, schema_version: 2, sources: [source] });
  }
  if (path.endsWith('/context')) {
    return Response.json({ ...version, models: [{ name: 'scores', columns: [{ name: 'exam' }, { name: 'score' }] }] });
  }
  if (path === '/query') {
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject(publication);
    expect(body).not.toHaveProperty('physical_sql');
    expect(body).not.toHaveProperty('source_id');
    const distinct = body.semantic_sql.includes('DISTINCT');
    return Response.json({ ...publication, dialect: 'postgres', request_id: 'query-1', truncated: false,
      columns: distinct ? ['k0', 'k1'] : ['m0', 'm1'], rows: distinct ? [['exam_demo', 'exam_demo']] : [[40, 2]], row_count: 1 });
  }
  if (path === '/plan') {
    const body = JSON.parse(String(init?.body));
    return Response.json({ ...version, request_id: 'plan-1', dialect: 'postgres', physical_sql: body.semantic_sql });
  }
  if (path === '/execute') {
    const sql = String(JSON.parse(String(init?.body)).physical_sql);
    const rows = sql.includes('DISTINCT') ? [['exam_demo', 'exam_demo']] : [[40, 2]];
    const columns = sql.includes('DISTINCT') ? ['k0', 'k1'] : ['m0', 'm1'];
    return Response.json({ request_id: 'exec-1', source_id: 'test', dialect: 'postgres', columns, rows, row_count: rows.length, truncated: false });
  }
  return new Response('unexpected', { status: 500 });
});

let dir: string;
let owner: string;
let pick: string | undefined;
let save: string | undefined;
let host: DataSemanticHost;
let tasks: Map<string, Record<string, unknown>>;
let sessions: Map<string, { agentId: string; scheduledTaskId?: string | null; imPlatform?: string | null }>;
let bindSemanticSession: ReturnType<typeof vi.fn>;
let workspace: ReturnType<typeof installSemanticWorkspace>;

const config = (name: string, patch: Record<string, unknown> = {}) => {
  const file = join(dir, name + '.json');
  writeFileSync(file, JSON.stringify({
    ...version, url: 'http://127.0.0.1:8090', token: 'x'.repeat(40), source_id: 'test', model: 'scores', ...patch,
  }));
  return file;
};
const task = (patch: Record<string, unknown> = {}) => ({
  id: 'task-1', name: '日报', agentId: 'main', payload: { prompt: 'p' }, delivery: { mode: 'none' },
  schedule: { cron: '0 9 * * *' }, sessionTarget: 'isolated', ...patch,
});

beforeEach(() => {
  vi.stubGlobal('fetch', service);
  dir = mkdtempSync(join(tmpdir(), 'semantic-workspace-'));
  owner = 'local';
  pick = undefined;
  save = undefined;
  host = new DataSemanticHost();
  tasks = new Map();
  sessions = new Map([
    ['s1', { agentId: 'main', scheduledTaskId: null }],
    ['im', { agentId: 'main', imPlatform: 'feishu' }],
    ['run', { agentId: 'main', scheduledTaskId: 'task-1' }],
  ]);
  bindSemanticSession = vi.fn(async () => {});
  workspace = installSemanticWorkspace({
    root: join(dir, 'state'),
    cipher: {
      isEncryptionAvailable: () => true,
      encryptString: value => Buffer.from(value),
      decryptString: value => value.toString(),
    },
    owner: () => owner,
    allowed: id => id !== 'blocked',
    session: id => sessions.get(id) ?? null,
    bootstrap: () => ({
      runtimeAdapter: { resolveExistingDshSessionId: (id: string) => 'native:' + id },
      hostManager: { isReady: () => true, bindSemanticSession, semanticSnapshot: (native: string, file: string) => host.snapshot(native, file) },
      scheduler: { getTask: (id: string) => tasks.get(id) ?? null, listTasks: () => [...tasks.values()] },
    } as unknown as DshBootstrap),
    pick: async () => pick,
    save: async () => save,
  });
});

afterEach(() => {
  host.revoke();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

async function importDataset(name: string, patch: Record<string, unknown> = {}) {
  pick = config(name, patch);
  const view = await workspace.invoke({ action: 'import', agent: 'main' });
  const dataset = view.datasets?.at(-1);
  if (!dataset) throw new Error('import failed: ' + view.error);
  return dataset.id;
}

test('discovers, seals and reopens a managed connection and revokes access on removal', async () => {
  const connection = { url: 'http://127.0.0.1:8090', token: 'x'.repeat(40), gateway: false };
  const options = await workspace.invoke({ action: 'discover', agent: 'main', connection });
  expect(options.options).toEqual([{ ...publication, model: 'edu', scope: 'bundle' }]);
  const view = await workspace.invoke({ action: 'configure', agent: 'main', connection,
    option: options.options![0], name: '成绩' });
  expect(view).toMatchObject({ saved: true, catalog: { executionConfigured: true } });
  expect(JSON.stringify(view)).not.toContain(connection.token);
  const root = join(dir, 'state');
  expect(readFileSync(join(root, readdirSync(root)[0]), 'utf8')).not.toContain(connection.token);
  owner = 'other';
  expect((await workspace.invoke({ action: 'list', agent: 'main' })).datasets).toEqual([]);
  owner = 'local';
  const dataset = view.datasets![0].id;
  await workspace.invoke({ action: 'select', agent: 'main', dataset });
  const selection = semanticSelection('s1', 'main')!;
  const grant = await host.bind('s1', selection.file, selection.check, selection.config!());
  const discover = () => host.dispatch({ sessionId: 's1', grant, tool: 'semantic_discover' }, signal);
  expect(await discover()).toMatchObject({ model: 'edu', sources: [{ source: 'scores' }] });
  sessions.set('new-session', { agentId: 'analyst' });
  expect(semanticSelection('new-session', 'analyst')).toBeUndefined();
  await workspace.invoke({ action: 'select', agent: 'analyst', dataset });
  const inherited = semanticSelection('new-session', 'analyst')!;
  const analystGrant = await host.bind('new-session', inherited.file, inherited.check, inherited.config!());
  await expect(host.dispatch({ sessionId: 'new-session', grant: analystGrant, tool: 'semantic_discover' }, signal))
    .resolves.toMatchObject({ model: 'edu', sources: [{ source: 'scores' }] });
  await workspace.invoke({ action: 'forget', agent: 'main', dataset });
  await expect(discover()).rejects.toThrow(SemanticError);
});

test('one publication routes to two views without sharing refs or accepting foreign sources', async () => {
  const connection = { url: 'http://localhost:8090', token: 'x'.repeat(40), gateway: false };
  const directory = () => Response.json({ ...version, schema_version: 2, sources: [source, { ...source, object: 'other' }] });
  service.mockResolvedValueOnce(Response.json({ bundles: [publication] }));
  const found = await workspace.invoke({ action: 'discover', agent: 'main', connection });
  expect(found.options).toHaveLength(1);
  const withDirectory = () => service.mockResolvedValueOnce(Response.json({ bundles: [publication] })).mockResolvedValueOnce(directory());
  withDirectory();
  const saved = await workspace.invoke({ action: 'configure', agent: 'main', connection, option: found.options![0] });
  expect(saved.catalog?.sources?.map(s => s.source)).toEqual(['scores', 'other']);
  await workspace.invoke({ action: 'select', agent: 'main', dataset: saved.datasets![0].id });
  const selected = semanticSelection('s1', 'main')!;
  const grant = await host.bind('s1', selected.file, selected.check, selected.config!());
  const dispatch = (tool: string, args: object) => host.dispatch({ sessionId: 's1', grant, tool, args }, signal);
  const resolve = async (object: string) => {
    withDirectory();
    const resolved = await dispatch('semantic_resolve', { source: object, dimension: 'exam', text: '*' });
    return (resolved.candidates as { ref: string }[])[0].ref;
  };
  const first = await resolve('scores');
  const second = await resolve('other');
  const query = (ref: string) => dispatch('semantic_query', { source: 'other', measures: ['valid.avg', 'valid.count'], filters: [ref] });
  withDirectory();
  await expect(query(first)).rejects.toThrow(/来源/);
  withDirectory();
  expect(await query(second)).toMatchObject({ source: 'other', rows: [[40, 2]] });
  expect((await host.snapshot('s1', selected.file))?.dataset).toBe('edu / other');
  await expect(dispatch('semantic_query', {})).rejects.toThrow(/source/);
  await expect(dispatch('semantic_discover', { source: 'foreign' })).rejects.toThrow(SemanticError);
});

test('an unbound legacy publication needs no manual execution or column fields', async () => {
  const connection = { url: 'http://localhost:8090', token: 'x'.repeat(40), gateway: false };
  service.mockResolvedValueOnce(Response.json({ bundles: [version] }))
    .mockResolvedValueOnce(Response.json({ ...version, schema_version: 2, sources: [] }))
    .mockResolvedValueOnce(Response.json({ ...version, models: [{ name: 'scores', columns: [
      { name: 'exam', type: 'varchar' }, { name: 'score', type: 'double' },
    ] }] }));
  const result = await workspace.invoke({ action: 'discover', agent: 'main', connection });
  const view = await workspace.invoke({ action: 'configure', agent: 'main', connection, option: result.options![0] });
  expect(view.catalog?.sources?.[0].measures.map(m => m.id)).toEqual(['score.avg', 'score.count']);
  expect(view.catalog?.executionConfigured).toBe(false);
});

test('rejects insecure remote addresses before contacting the service and does not save failed connections', async () => {
  const connection = { url: 'http://semantic.example.com', token: 'x'.repeat(40), gateway: false };
  service.mockClear();
  await expect(workspace.invoke({ action: 'discover', agent: 'main', connection })).rejects.toThrow(/HTTPS/);
  expect(service).not.toHaveBeenCalled();
  service.mockResolvedValueOnce(new Response('private', { status: 401 }));
  await expect(workspace.invoke({ action: 'configure', agent: 'main', connection: { ...connection, url: 'https://semantic.example.com' },
    option: { ...version, model: 'edu', scope: 'bundle' } })).rejects.toThrow(/授权/);
  expect((await workspace.invoke({ action: 'list', agent: 'main' })).datasets).toEqual([]);
});

test('imports a trusted connection, shows its definitions and never returns credentials', async () => {
  pick = config('edu');
  const imported = await workspace.invoke({ action: 'import', agent: 'main' });
  expect(imported.catalog).toMatchObject({ catalog: 'v2', model: 'scores', executionConfigured: true });
  expect(imported.catalog?.measures.map(measure => measure.id)).toEqual(['valid.avg', 'valid.count']);
  expect(imported.selected).toBeUndefined();
  expect(JSON.stringify(imported)).not.toContain('x'.repeat(40));
  const id = imported.datasets?.[0].id;
  const view = await workspace.invoke({ action: 'list', agent: 'main', task: 'show' });
  expect(view.datasets).toEqual([{ id, name: 'edu', model: 'scores', version: version.manifest_hash, gateway: false }]);
  const inspected = await workspace.invoke({ action: 'inspect', agent: 'main', dataset: id });
  expect(inspected.catalog?.dimensions?.map(dimension => dimension.id)).toEqual(['exam', 'school']);
});

test('new sessions inherit only their own agent default and respect previous bindings and overrides', async () => {
  const first = await importDataset('first');
  const second = await importDataset('second');
  for (const id of ['existing', 'off', 'next', 'cleared']) sessions.set(id, { agentId: 'analyst' });
  await workspace.invoke({ action: 'select', agent: 'main', dataset: first });
  expect(semanticSelection('existing', 'analyst')).toBeUndefined();
  await workspace.invoke({ action: 'select', agent: 'analyst', dataset: second });
  expect(semanticSelection('existing', 'analyst')?.file).toBe(join(dir, 'second.json'));
  await workspace.invoke({ action: 'select', agent: 'analyst', session: 'off', dataset: '' });
  expect((await workspace.invoke({ action: 'list', agent: 'analyst' })).selected).toBe(second);
  await workspace.invoke({ action: 'select', agent: 'analyst', dataset: first });
  expect(semanticSelection('existing', 'analyst')?.file).toBe(join(dir, 'second.json'));
  expect(semanticSelection('off', 'analyst')).toBeUndefined();
  expect(semanticSelection('next', 'analyst')?.file).toBe(join(dir, 'first.json'));
  await workspace.invoke({ action: 'select', agent: 'analyst', dataset: '' });
  expect(semanticSelection('cleared', 'analyst')).toBeUndefined();
  expect(semanticSelection('s1', 'main')?.file).toBe(join(dir, 'first.json'));
});

test('reading a result does not bind the default before a turn', async () => {
  const first = await importDataset('first');
  const second = await importDataset('second');
  await workspace.invoke({ action: 'select', agent: 'main', dataset: first });
  const view = await workspace.invoke({ action: 'result', session: 's1', agent: 'main' });
  expect(view.locked).toBeFalsy();
  expect(view.snapshot).toBeNull();
  await workspace.invoke({ action: 'select', session: 's1', agent: 'main', dataset: second });
  expect(semanticSelection('s1', 'main')?.file).toBe(join(dir, 'second.json'));
});

test('a missing connection is a recoverable semantic error', async () => {
  const id = await importDataset('edu');
  await workspace.invoke({ action: 'select', agent: 'main', dataset: id });
  rmSync(join(dir, 'edu.json'));
  expect(() => semanticSelection('s1', 'main')).toThrow(SemanticError);
});

test('binds the agent default to a session, locks the session and requires a new one to switch', async () => {
  const first = await importDataset('first');
  const second = await importDataset('second');
  await workspace.invoke({ action: 'select', agent: 'main', dataset: first });
  const selection = semanticSelection('s1', 'main');
  expect(selection?.file).toBe(join(dir, 'first.json'));
  expect(semanticSelection('im', 'main')).toBeUndefined();
  expect((await workspace.invoke({ action: 'list', session: 's1', agent: 'main' })).locked).toBe(first);
  await expect(workspace.invoke({ action: 'select', session: 's1', agent: 'main', dataset: second }))
    .rejects.toThrow(/新开会话/);
  await workspace.invoke({ action: 'select', session: 's1', agent: 'main', dataset: '' });
  expect(semanticSelection('s1', 'main')).toBeUndefined();
  await expect(workspace.invoke({ action: 'select', session: 's1', agent: 'main', dataset: second }))
    .rejects.toThrow(/新开会话/);
  await workspace.invoke({ action: 'select', session: 's1', agent: 'main', dataset: first });
  expect(bindSemanticSession).toHaveBeenCalledWith('native:s1', false);
});

test('exports the last query result with its definitions and refuses stale or foreign results', async () => {
  const id = await importDataset('edu');
  await workspace.invoke({ action: 'select', session: 's1', agent: 'main', dataset: id });
  const selection = semanticSelection('s1', 'main')!;
  const grant = await host.bind('native:s1', selection.file, selection.check);
  const resolved = await host.dispatch({
    sessionId: 'native:s1', grant, tool: 'semantic_resolve', args: { dimension: 'exam', text: 'demo' },
  }, signal);
  const ref = (resolved.candidates as { ref: string }[])[0].ref;
  const queried = await host.dispatch({
    sessionId: 'native:s1', grant, tool: 'semantic_query', args: { measures: ['valid.avg', 'valid.count'], filters: [ref] },
  }, signal);
  expect(queried).toMatchObject({ columns: ['均分', '有效人数'], rows: [[40, 2]], result_id: expect.any(String) });

  const result = await workspace.invoke({ action: 'result', session: 's1', agent: 'main' });
  expect(result.snapshot).toMatchObject({ rows: [[40, 2]], truncated: false, version: version.manifest_hash });
  save = join(dir, 'report.xlsx');
  const exported = await workspace.invoke({ action: 'export', session: 's1', agent: 'main', resultId: queried.result_id });
  expect(exported.saved).toBe(true);
  const XLSX = await import('xlsx');
  const book = XLSX.read(readFileSync(save), { type: 'buffer' });
  expect(book.SheetNames).toEqual(['查询结果', '口径与来源']);
  expect(XLSX.utils.sheet_to_json<unknown[]>(book.Sheets['查询结果'], { header: 1 })).toEqual([['均分', '有效人数'], [40, 2]]);
  const provenance = XLSX.utils.sheet_to_json<string[]>(book.Sheets['口径与来源'], { header: 1 });
  expect(provenance).toContainEqual(['规划请求', 'plan-1']);
  expect(provenance).toContainEqual(['执行请求', 'exec-1']);

  await expect(workspace.invoke({ action: 'export', session: 's1', agent: 'main', resultId: 'other' }))
    .rejects.toThrow(/重新查看/);
  await expect(workspace.invoke({ action: 'export', session: 's1', agent: 'main', resultId: queried.result_id }))
    .rejects.toThrow();
  await expect(workspace.invoke({ action: 'result', session: 'im', agent: 'main' })).rejects.toThrow(/不支持/);
  await expect(workspace.invoke({ action: 'result', session: 'blocked', agent: 'main' })).rejects.toThrow(/无权/);
});

test('authorizes a scheduled task separately and withdraws it when the task changes', async () => {
  const id = await importDataset('edu');
  tasks.set('task-1', task());
  tasks.set('task-2', task({ id: 'task-2', name: '周报', delivery: { mode: 'im' } }));
  const listed = await workspace.invoke({ action: 'list', agent: 'main', task: 'show' });
  expect(listed.tasks).toEqual([{ id: 'task-1', name: '日报', dataset: undefined }]);
  expect(semanticSelection('run', 'main', 'task-1')).toBeUndefined();

  await workspace.invoke({ action: 'task', agent: 'main', task: 'task-1', dataset: id });
  const selection = semanticSelection('run', 'main', 'task-1');
  expect(selection?.file).toBe(join(dir, 'edu.json'));
  tasks.set('task-1', task({ payload: { prompt: 'changed' } }));
  expect(() => semanticSelection('run', 'main', 'task-1')).toThrow(/重新授权/);
  await expect(workspace.invoke({ action: 'task', agent: 'main', task: 'task-2', dataset: id })).rejects.toThrow(/本地独立任务/);
  await expect(workspace.invoke({ action: 'select', session: 'run', agent: 'main', dataset: '' })).rejects.toThrow(/无法更改/);
});

test('keeps accounts apart, forgets datasets and reports why a turn lost business data', async () => {
  const id = await importDataset('edu');
  await workspace.invoke({ action: 'select', session: 's1', agent: 'main', dataset: id });
  semanticIssue('s1', '连接配置已变更，请重新导入审核');
  expect((await workspace.invoke({ action: 'list', session: 's1', agent: 'main' })).issue).toBe('连接配置已变更，请重新导入审核');
  await workspace.invoke({ action: 'select', session: 's1', agent: 'main', dataset: id });
  expect((await workspace.invoke({ action: 'list', session: 's1', agent: 'main' })).issue).toBeUndefined();

  writeFileSync(join(dir, 'edu.json'), JSON.stringify({ broken: true }));
  expect(() => semanticSelection('s1', 'main')).toThrow(/连接配置已变更/);
  owner = 'other-account';
  expect((await workspace.invoke({ action: 'list', session: 's1', agent: 'main' })).datasets).toEqual([]);
  expect(semanticSelection('s1', 'main')).toBeUndefined();
  owner = 'local';
  await workspace.invoke({ action: 'forget', agent: 'main', dataset: id });
  const view = await workspace.invoke({ action: 'list', session: 's1', agent: 'main' });
  expect(view.datasets).toEqual([]);
  expect(view.selected).toBe('');
  owner = null;
  await expect(workspace.invoke({ action: 'list', agent: 'main' })).rejects.toThrow(/无权/);
});

test('rejects malformed requests and connection files that changed during review', async () => {
  await expect(workspace.invoke({ action: 'list' } as never)).rejects.toThrow(/无效/);
  await expect(workspace.invoke({ action: 'select', agent: 'main', dataset: 7 } as never)).rejects.toThrow(/无效/);
  pick = config('edu', { url: 'http://example.com' });
  await expect(workspace.invoke({ action: 'import', agent: 'main' })).rejects.toThrow(/配置无效/);
  pick = config('gateway', { gateway: true, token: 'y'.repeat(40), policy: 'pilot' });
  const imported = await workspace.invoke({ action: 'import', agent: 'main' });
  expect(imported.datasets?.[0]).toMatchObject({ name: 'edu', gateway: true });
  expect(imported.catalog?.measures).toHaveLength(2);
});

test('workbook carries the truncation flag and every definition line', async () => {
  const XLSX = await import('xlsx');
  const bytes = await workbook({
    id: 'r1', dataset: 'edu / scores', version: version.manifest_hash, time: '2026-01-01T00:00:00.000Z',
    columns: ['学校', '均分'], rows: [['a', 1]], truncated: true, details: ['plan-1', 'exec-1', 'valid.avg · 均分'],
  });
  const book = XLSX.read(bytes, { type: 'buffer' });
  expect(XLSX.utils.sheet_to_json<string[]>(book.Sheets['口径与来源'], { header: 1 }))
    .toContainEqual(['结果范围', '部分结果，已截断']);
  expect(XLSX.utils.sheet_to_json<string[]>(book.Sheets['口径与来源'], { header: 1 }))
    .toContainEqual(['口径或条件', 'valid.avg · 均分']);
});
