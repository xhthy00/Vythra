import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, expect, test, vi } from 'vitest';

import { DataSemanticHost } from './dataSemantic';
import { DshHostManager } from './dshHostManager';
import { shouldStripDshInheritedEnvKey } from './dshProfileManager';

const root = mkdtempSync(join(tmpdir(), 'semantic-host-'));
const file = join(root, 'config.json');
const version = { bundle_id: 'demo', manifest_hash: 'a'.repeat(64) };
const config = {
  ...version, url: 'http://127.0.0.1:8090', token: 'x'.repeat(40), source_id: 'test',
  model: 'scores', dimension: 'exam', value: 'score',
};
const plan = { ...version, request_id: 'plan', physical_sql: 'private SQL', dialect: 'postgres' };
const result = {
  request_id: 'exec', source_id: 'test', dialect: 'postgres', columns: ['entity_key'],
  rows: [['exam_demo']], row_count: 1, truncated: false,
};
const signal = new AbortController().signal;
const host = new DataSemanticHost();
const http = vi.fn<typeof fetch>();
const setConfig = (patch: Record<string, unknown>) => writeFileSync(file, JSON.stringify({ ...config, ...patch }));
async function bind(patch = {}) {
  setConfig(patch);
  vi.stubGlobal('fetch', http);
  const grant = await host.bind('a', file);
  return { sessionId: 'a', grant, tool: 'semantic_resolve', args: { text: '*' } };
}

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(() => {
  host.revoke();
  http.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('a scoped class candidate can only be used with its original school', async () => {
  const body = await bind({ dimension: undefined, value: undefined });
  const source = {
    object: 'scores', grain: [], capabilities: [],
    dimensions: [
      { id: 'school', fields: ['school_id'], labels: [], parents: [], identity_scope: 'global' },
      { id: 'class', fields: ['class_id'], labels: [], parents: ['school'], identity_scope: 'parent' },
    ],
    measures: [{ id: 'avg', field: 'score', operation: 'avg', required_dimensions: [], population: 'all' }],
  };
  const catalog = () => Response.json({ ...version, schema_version: 2, sources: [source] });
  async function resolve(dimension: string, key: string, filters: string[] = []) {
    http.mockResolvedValueOnce(catalog()).mockResolvedValueOnce(Response.json(plan))
      .mockResolvedValueOnce(Response.json({ ...result, columns: ['k0'], rows: [[key]] }));
    const data = await host.dispatch({ ...body, args: { text: '*', dimension, filters } }, signal);
    return (data.candidates as { ref: string }[])[0].ref;
  }
  const a = await resolve('school', 'a');
  const b = await resolve('school', 'b');
  const child = await resolve('class', '1', [a]);
  const query = (parent: string) => host.dispatch({
    ...body, tool: 'semantic_query', args: { filters: [parent, child], measures: ['avg'] },
  }, signal);
  http.mockResolvedValueOnce(catalog());
  await expect(query(b)).rejects.toThrow(/上级维度/);
  http.mockResolvedValueOnce(catalog()).mockResolvedValueOnce(Response.json(plan))
    .mockResolvedValueOnce(Response.json({ ...result, columns: ['m0'], rows: [[40]] }));
  expect(await query(a)).toMatchObject({ rows: [[40]] });
});

test('bound lookups send composite keys as independent AND filters', async () => {
  const binding_id = 'b'.repeat(32);
  const body = await bind({ dimension: undefined, value: undefined, source_id: undefined, binding_id });
  const source = {
    object: 'scores', grain: [], capabilities: [],
    dimensions: [
      { id: 'school', fields: ['school_id', 'school_name'], labels: [], parents: [], identity_scope: 'global' },
      { id: 'class', fields: ['class_id'], labels: [], parents: ['school'], identity_scope: 'parent' },
    ],
    measures: [{ id: 'avg', field: 'score', operation: 'avg', required_dimensions: [], population: 'all' }],
  };
  function respond(row: string[]) {
    http.mockResolvedValueOnce(Response.json({ bundles: [{ ...version, binding_id }] }))
      .mockResolvedValueOnce(Response.json({ ...version, schema_version: 2, sources: [source] }))
      .mockResolvedValueOnce(Response.json({
        ...version, ...result, binding_id, dialect: 'postgres', columns: row.map((_, i) => 'k' + i), rows: [row],
      }));
  }
  respond(['a', 'School']);
  const data = await host.dispatch({ ...body, args: { text: '*', dimension: 'school' } }, signal) as {
    candidates: { ref: string }[];
  };
  respond(['a1']);
  await host.dispatch({ ...body, args: { text: '*', dimension: 'class', filters: [data.candidates[0].ref] } }, signal);
  const sql = JSON.parse(String(http.mock.calls.at(-1)?.[1]?.body)).semantic_sql;
  expect(sql).toContain("WHERE school_id = 'a' AND school_name = 'School'");
});

test('V2 metadata is projected without credentials, SQL or unrelated fields', async () => {
  const body = await bind();
  http.mockResolvedValueOnce(Response.json({ ...version, models: [{
    name: 'scores', columns: [{ name: 'exam' }, { name: 'score', description: 'valid only' }],
  }] })).mockResolvedValueOnce(Response.json({ ...version, schema_version: 2, sources: [{
    object: 'scores', measures: [{ id: 'average', field: 'score', operation: 'avg', required_dimensions: ['exam'] },
      { id: 'hidden', field: 'other' }],
  }] }));
  const data = await host.dispatch({ ...body, tool: 'semantic_discover' }, signal);
  expect(data).toMatchObject({ catalog: 'v2', definition: 'valid only', measures: [{ id: 'average' }] });
  expect(JSON.stringify(data)).not.toContain(config.token);
  expect(http.mock.calls[0][1]).toMatchObject({ redirect: 'error', headers: { authorization: 'Bearer ' + config.token } });
  expect(shouldStripDshInheritedEnvKey('VYTHRA_SEMANTIC_CONFIG')).toBe(true);
});

test('planning without an execution source returns no SQL or numbers', async () => {
  const body = await bind({ source_id: undefined });
  http.mockResolvedValueOnce(Response.json(plan));
  expect(await host.dispatch(body, signal)).toMatchObject({ status: 'planned_only', planId: 'plan' });
  expect(http).toHaveBeenCalledOnce();
});

test.each([401, 403, 404, 409, 422, 503])('HTTP %i never leaks error details or retries', async status => {
  const body = await bind();
  http.mockResolvedValueOnce(new Response('secret SQL', { status }));
  await expect(host.dispatch(body, signal)).rejects.toThrow(/^DataSemantic (?!.*secret)/);
  expect(http).toHaveBeenCalledOnce();
});

test.each([
  ['planning', 'INVALID_SQL', '语义查询规划失败'],
  ['validation', 'INVALID_SQL', 'SQL 校验未通过'],
  ['execution', 'QUERY_FAILED', '数据库执行失败'],
  ['execution', 'RESULT_TYPE_UNSUPPORTED', '数据类型'],
])('bound query identifies %s errors without exposing service details (%s)', async (stage, code, reason) => {
  const body = await bind({ source_id: undefined, binding_id: 'b'.repeat(32) });
  http.mockResolvedValueOnce(Response.json({
    request_id: 'trace-001', error: { code, stage, message: 'private SQL', fields: ['password'] },
  }, { status: 422 }));
  const failure = host.dispatch(body, signal);
  await expect(failure).rejects.toThrow(new RegExp(reason + '.*HTTP 422.*' + code + '.*trace-001'));
  await expect(failure).rejects.not.toThrow(/private|password/);
  expect(http).toHaveBeenCalledOnce();
});

test('drops malformed error identifiers and accepts a valid trace header on non-JSON errors', async () => {
  const body = await bind();
  http.mockResolvedValueOnce(Response.json({ request_id: 'private SQL', error: { code: 'secret text' } }, { status: 422 }));
  await expect(host.dispatch(body, signal)).rejects.toThrow(/^DataSemantic (?!.*(?:private|secret))/);
  http.mockResolvedValueOnce(new Response('secret', { status: 503, headers: { 'x-request-id': 'trace-002' } }));
  await expect(host.dispatch(body, signal)).rejects.toThrow(/HTTP 503.*trace-002/);
});

test('prevents stale planning or wrong execution source from returning rows', async () => {
  const body = await bind();
  http.mockResolvedValueOnce(Response.json({ ...plan, manifest_hash: 'b'.repeat(64) }));
  await expect(host.dispatch(body, signal)).rejects.toThrow(/版本/);
  expect(http).toHaveBeenCalledOnce();
  http.mockResolvedValueOnce(Response.json(plan)).mockResolvedValueOnce(Response.json({ ...result, source_id: 'wrong' }));
  await expect(host.dispatch(body, signal)).rejects.toThrow(/格式/);
});

test('rejects mismatched session, SQL fragments, insecure endpoints and expired grants', async () => {
  await expect(bind({ url: 'http://example.com' })).rejects.toThrow(/配置/);
  await expect(bind({ value: 'score)' })).rejects.toThrow(/配置/);
  const body = await bind();
  await expect(host.dispatch({ ...body, sessionId: 'other' }, signal)).rejects.toThrow(/授权/);
  await expect(host.dispatch({ ...body, args: { text: "a'b" } }, signal)).rejects.toThrow(/关键词/);
  await expect(host.dispatch({ ...body, tool: 'execute' }, signal)).rejects.toThrow(/授权/);
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 901_000);
  await expect(host.dispatch(body, signal)).rejects.toThrow(/授权/);
  expect(http).not.toHaveBeenCalled();
});

test('rebind keeps same-session references but rejects old grants, truncated and invalid results', async () => {
  const body = await bind();
  http.mockResolvedValueOnce(Response.json(plan)).mockResolvedValueOnce(Response.json(result));
  const resolved = await host.dispatch(body, signal);
  if (!('candidates' in resolved)) throw new Error('expected candidates');
  const args = { ref: resolved.candidates[0].ref };
  const query = { ...await bind(), tool: 'semantic_query', args };
  await expect(host.dispatch(body, signal)).rejects.toThrow(/授权/);
  const aggregate = { ...result, columns: ['valid_avg', 'valid_count'], rows: [[null, 0]] };
  http.mockResolvedValueOnce(Response.json(plan)).mockResolvedValueOnce(Response.json({ ...aggregate, truncated: true }));
  await expect(host.dispatch(query, signal)).rejects.toThrow(/格式/);
  http.mockResolvedValueOnce(Response.json(plan)).mockResolvedValueOnce(Response.json(aggregate));
  expect(await host.dispatch(query, signal)).toMatchObject({ valid_avg: null, valid_count: 0 });
  const changed = await bind({ source_id: 'new' });
  await expect(host.dispatch({ ...query, grant: changed.grant }, signal)).rejects.toThrow(/引用/);
});

test('revoking a session while planning prevents execution', async () => {
  const body = await bind();
  http.mockImplementationOnce(async () => {
    host.revoke('a');
    return Response.json(plan);
  });
  await expect(host.dispatch(body, signal)).rejects.toThrow(/取消/);
  expect(http).toHaveBeenCalledOnce();
});

test('actual owner bridge requires both credentials and scoped grant', async () => {
  const manager = new DshHostManager({
    userDataDir: root, runtimeDir: root, hostBundleDir: root, skillsDir: root, executablePath: process.execPath,
  });
  setConfig({ source_id: undefined });
  const grant = await manager['semantic'].bind('a', file);
  await manager['ensureBridgeServer']();
  const send = (secret: string, sessionId: string) => fetch(manager['bridgeUrl'] + '/dsh-bridge/semantic', {
    method: 'POST', headers: { authorization: 'Bearer ' + secret },
    body: JSON.stringify({ sessionId, grant, tool: 'semantic_query', args: { ref: 'invalid' } }),
  });
  try {
    expect((await send('invalid', 'a')).status).toBe(401);
    expect((await (await send(manager['bridgeSecret'], 'b')).json()).error).toMatch(/授权/);
    expect((await (await send(manager['bridgeSecret'], 'a')).json()).error).toMatch(/引用/);
  } finally {
    await manager.stop();
  }
});
