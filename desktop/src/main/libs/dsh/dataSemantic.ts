import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

// Single trusted desktop, one pinned publication. No caller-controlled SQL or endpoint.
export interface Config {
  scope?: 'bundle';
  url: string;
  token: string;
  bundle_id: string;
  manifest_hash: string;
  binding_id?: string;
  source_id?: string;
  model: string;
  dimension?: string;
  value?: string;
  gateway?: boolean;
  measures?: string[];
  dimensions?: string[];
  policy?: string;
  name?: string;
}

/** `status` is the HTTP status a gateway should answer with; the desktop only reads the message. */
export class SemanticError extends Error {
  readonly status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.status = status;
  }
}
function requireValid(ok: unknown, message = 'DataSemantic 响应格式不正确', status = 422): asserts ok {
  if (!ok) throw new SemanticError(message, status);
}

const identifier = /^[A-Za-z][A-Za-z0-9_]{0,62}$/;
const resource = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const safeValue = /^[\p{L}\p{N} ._-]{1,128}$/u;

export async function readConfig(file: string): Promise<Config> {
  try {
    if (!isAbsolute(file)) throw new Error();
    return validateConfig(JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')));
  } catch {
    throw new SemanticError('DataSemantic 本机配置无效，请检查地址、凭据及发布绑定');
  }
}

function endpoint(c: Pick<Config, 'url' | 'token'>) {
  let url: URL;
  try {
    url = new URL(c.url);
  } catch {
    throw new SemanticError('请输入完整的语义服务地址');
  }
  requireValid(!url.username && !url.password && !url.search && !url.hash &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname))),
    '请填写 HTTPS 服务根地址，仅本机可使用 HTTP');
  requireValid(typeof c.token === 'string' && /^[!-~]{32,512}$/.test(c.token), '语义 Key 必须为 32 至 512 个可见 ASCII 字符');
  return { url: url.href.replace(/\/+$/, ''), token: c.token };
}

export function validateConfig(c: Config): Config {
  try {
    if (typeof c.bundle_id !== 'string' || !resource.test(c.bundle_id) ||
        typeof c.manifest_hash !== 'string' || !/^[a-f0-9]{64}$/.test(c.manifest_hash) ||
        (c.binding_id !== undefined && (c.source_id !== undefined || typeof c.binding_id !== 'string' || !/^[a-f0-9]{32}$/.test(c.binding_id))) ||
        (c.source_id !== undefined && (typeof c.source_id !== 'string' || !resource.test(c.source_id))) ||
        (c.gateway !== undefined && typeof c.gateway !== 'boolean') ||
        (c.policy !== undefined && (typeof c.policy !== 'string' || !resource.test(c.policy))) ||
        ![c.measures, c.dimensions].every(list => list === undefined || (Array.isArray(list) &&
          list.every(v => typeof v === 'string' && resource.test(v)))) ||
        (c.scope !== undefined && (c.scope !== 'bundle' || c.model !== c.bundle_id ||
          c.dimension !== undefined || c.value !== undefined || c.measures !== undefined || c.dimensions !== undefined)) ||
        ![...(c.scope ? [] : [c.model]), ...(c.dimension === undefined && c.value === undefined ? [] : [c.dimension, c.value])]
          .every(v => typeof v === 'string' && identifier.test(v))) throw new Error();
    return { ...c, ...endpoint(c) };
  } catch {
    throw new SemanticError('DataSemantic 本机配置无效，请检查地址、凭据及发布绑定');
  }
}

type Row = (string | number | null)[];
type Binding = {
  id: string;
  grant: string;
  expires: number;
  config: Config;
  managed: boolean;
  choices: Map<string, string>;
  entities: Map<string, Entity>;
  remoteSession: string;
  file: string;
  check?: () => void;
  snapshot?: SemanticSnapshot;
  controller: AbortController;
};

const stale = 'DataSemantic 发布版本不匹配，请重新审核绑定';
const denied = 'DataSemantic 会话已失效或未授权';
const unavailable = 'DataSemantic 请求失败，请检查连接及服务状态';

async function semanticHttpError(response: Response, endpoint: string): Promise<SemanticError> {
  // Service messages and validation details may contain SQL, input values or connection data.
  // Only relay constrained diagnostic identifiers and locally defined explanations.
  let body: { error?: { code?: string; stage?: string }; request_id?: string } | null = null;
  if (response.headers.get('content-type')?.includes('application/json')) {
    try {
      body = await response.json();
    } catch {
      // Invalid JSON still has a usable HTTP status and possibly a trace header.
    }
  } else {
    await response.body?.cancel();
  }
  const rawCode = body?.error?.code;
  const code = typeof rawCode === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(rawCode) ? rawCode : '';
  const id = body?.request_id ?? response.headers.get('x-request-id');
  const requestId = typeof id === 'string' && resource.test(id) ? id : '';
  const { status } = response;
  const info = [`HTTP ${status}`, code, requestId && `请求 ID ${requestId}`].filter(Boolean).join(' · ');
  const fail = (message: string, gatewayStatus = 422) => new SemanticError(`${message}（${info}）`, gatewayStatus);
  if (status === 409) return fail(endpoint.endsWith('/query') ? '模型版本或执行源绑定已变更，请重新获取语义模型' : stale, 409);
  if (code === 'DB_PERMISSION_DENIED') return fail('DataSemantic 执行源缺少数据库读取权限', 403);
  if (code === 'DB_AUTH_FAILED') return fail('DataSemantic 执行源的数据库身份验证失败', 502);
  if ([401, 403].includes(status)) return fail('DataSemantic 身份验证或访问授权失败', 502);
  if (status === 404) return fail('DataSemantic 发布物或执行源不存在');
  if (status === 503) return fail('DataSemantic 服务繁忙或未启用执行，请检查服务配置');
  if (code === 'INVALID_REQUEST') return fail('DataSemantic 请求参数不符合接口要求');
  if (body?.error?.stage === 'planning' || code === 'PLANNING_FAILED' ||
      (status === 422 && endpoint.endsWith('/plan'))) {
    return fail('DataSemantic 语义查询规划失败，请核对已发布的模型和字段');
  }
  if (code === 'INVALID_SQL' || body?.error?.stage === 'validation') {
    return fail('DataSemantic SQL 校验未通过，请检查视图表达式和支持的函数');
  }
  if (code === 'EXECUTION_TIMEOUT') return fail('DataSemantic 数据库查询超时，请先按已发布的维度缩小范围再查询。仅减少返回行数可能仍需全量聚合', 504);
  if (code === 'RESULT_TOO_LARGE') return fail('DataSemantic 查询结果过大，请缩小查询范围');
  if (code === 'RESULT_TYPE_UNSUPPORTED') return fail('DataSemantic 不支持查询结果中的数据类型');
  if (code === 'DB_EXECUTION_FAILED' || code === 'QUERY_FAILED' || body?.error?.stage === 'execution') {
    return fail('DataSemantic 数据库执行失败，请核对执行源和物理表字段');
  }
  return fail('DataSemantic 请求被拒绝');
}

async function fetchData(c: Pick<Config, 'url' | 'token'>, endpoint: string, signal: AbortSignal, body?: object) {
  signal.throwIfAborted();
  const response = await fetch(c.url + endpoint, {
    method: body ? 'POST' : 'GET', signal, redirect: 'error',
    headers: { authorization: 'Bearer ' + c.token, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw await semanticHttpError(response, endpoint);
  return response.json();
}

async function request(c: Config, path: string, signal: AbortSignal, body?: object) {
  if (c.binding_id && path.includes('/semantic-catalog')) {
    const directory = await fetchData(c, '/internal/v1/bundles', signal);
    requireValid(directory.bundles?.some((row: Config) => row.bundle_id === c.bundle_id &&
      row.manifest_hash === c.manifest_hash && row.binding_id === c.binding_id),
    '执行源已解绑或变更，请重新获取语义模型', 409);
  }
  const data = await fetchData(c, '/internal/v1' + path, signal, body);
  if (path !== '/execute') requireValid(data?.bundle_id === c.bundle_id && data.manifest_hash === c.manifest_hash, stale);
  return data;
}

export async function discoverDatasets(connection: Pick<Config, 'url' | 'token' | 'gateway'>) {
  const signal = AbortSignal.timeout(20000);
  const options: Pick<Config, 'bundle_id' | 'manifest_hash' | 'model' | 'policy' | 'scope' | 'binding_id'>[] = [];
  try {
    const { url, token, gateway } = connection;
    const base = endpoint({ url, token });
    if (gateway) {
      const data = await fetchData(base, '/api/v1/datasets', signal);
      for (const { bundle_id, manifest_hash, model, policy, scope } of data.datasets) {
        requireValid(policy);
        validateConfig({ ...base, bundle_id, manifest_hash, model, policy, scope });
        options.push({ bundle_id, manifest_hash, model, policy, scope });
      }
    } else {
      const data = await fetchData(base, '/internal/v1/bundles', signal);
      for (const { bundle_id, manifest_hash, binding_id } of data.bundles) {
        const option = { bundle_id, manifest_hash, model: bundle_id, scope: 'bundle' as const, binding_id };
        validateConfig({ ...base, ...option });
        options.push(option);
      }
    }
    return options;
  } catch (error) {
    if (error instanceof SemanticError) throw error;
    throw new SemanticError(unavailable);
  }
}

async function catalog(c: Config, signal: AbortSignal) {
  if (!c.dimension) {
    const source = await sourceFor(c, signal);
    return {
      catalog: 'v2', model: c.model, grain: source.grain, executionConfigured: !!(c.binding_id || c.source_id),
      dimensions: source.dimensions.map(({ id, label, parents, description }) => ({ id, label, parents, description })),
      measures: source.measures.map(({ id, label, description, population, required_dimensions, operation }) =>
        ({ id, label, description, population, required_dimensions, operation })),
      capabilities: source.capabilities.map(({ id, measures, operations }) => ({ id, measures, operations })),
    };
  }
  const prefix = '/bundles/' + c.bundle_id;
  const context = await request(c, prefix + '/context', signal);
  const model = context.models.find((m: { name: string }) => m.name === c.model);
  const column = (name: string) => model?.columns.find((v: { name: string }) => v.name === name);
  requireValid(column(c.dimension) && column(c.value), '已发布模型缺少指定的维度或数值字段');
  const v2 = await request(c, prefix + '/semantic-catalog?objects=' + c.model, signal);
  requireValid(v2.schema_version === 2 && Array.isArray(v2.sources));
  const source = v2.sources.find((s: { object: string }) => s.object === c.model);
  // V2 data is descriptive. Never silently substitute a differently scoped published metric.
  const measures = (source?.measures ?? [])
    .filter((m: { field: string }) => m.field === c.value)
    .slice(0, 12).map((m: { id: string; operation: string; required_dimensions: string[] }) => ({
      id: m.id, operation: m.operation, required_dimensions: m.required_dimensions,
    }));
  return {
    model: c.model, dimension: c.dimension, value: c.value,
    definition: String(column(c.value).description ?? '').slice(0, 400),
    template: '按单个维度值计算该字段的 AVG 和 COUNT，排除空值，保留零值。目录指标仅供参考。',
    catalog: source ? 'v2' : 'context', measures, executionConfigured: !!(c.binding_id || c.source_id),
  };
}

async function execute(c: Config, sql: string, limit: number, signal: AbortSignal) {
  if (c.binding_id) {
    const data = await request(c, '/query', signal, {
      bundle_id: c.bundle_id, manifest_hash: c.manifest_hash, binding_id: c.binding_id,
      semantic_sql: sql, max_rows: limit,
    });
    requireValid(data.binding_id === c.binding_id && ['postgres', 'mysql'].includes(data.dialect) &&
      Array.isArray(data.columns) && Array.isArray(data.rows) && data.rows.length === data.row_count &&
      data.rows.length <= limit && typeof data.truncated === 'boolean' && typeof data.request_id === 'string');
    return { planned: false as const, planId: data.request_id as string, executionId: data.request_id as string,
      rows: data.rows as Row[], columns: data.columns as string[], truncated: data.truncated as boolean };
  }
  const plan = await request(c, '/plan', signal, {
    bundle_id: c.bundle_id, manifest_hash: c.manifest_hash, semantic_sql: sql,
  });
  requireValid(typeof plan.physical_sql === 'string' && plan.physical_sql.trim() &&
    typeof plan.request_id === 'string');
  if (!c.source_id) return { planned: true as const, planId: plan.request_id };
  requireValid(['postgres', 'mysql'].includes(plan.dialect), '当前方言不支持执行');
  const data = await request(c, '/execute', signal, {
    source_id: c.source_id, physical_sql: plan.physical_sql, max_rows: limit,
  });
  requireValid(data.source_id === c.source_id && data.dialect === plan.dialect &&
    Array.isArray(data.rows) && data.rows.length === data.row_count && data.rows.length <= limit &&
    typeof data.truncated === 'boolean' && typeof data.request_id === 'string');
  return {
    planned: false as const, planId: plan.request_id, executionId: data.request_id as string,
    rows: data.rows as Row[], columns: data.columns as string[], truncated: data.truncated as boolean,
  };
}

type Dimension = {
  id: string; label: string; description: string; fields: string[]; labels: string[];
  parents: string[]; identity_scope: string;
  candidate_source?: { object: string; fields: string[]; labels: string[] };
};
type Measure = {
  id: string; label: string; description: string; field: string; weight_field?: string;
  operation: string; population: string; required_dimensions: string[];
};
type Source = {
  object: string; dimensions: Dimension[]; measures: Measure[]; grain: string[];
  capabilities: { id: string; operations: string[]; measures: string[] }[];
};
type Entity = { source: string; dimension: string; values: Row; label: string; parents: Map<string, Row> };

function usableSource(source: Source) {
  return typeof source.object === 'string' && identifier.test(source.object) && source.measures?.length > 0;
}

// Only publications with no V2 directory use the limited AVG/COUNT compatibility template.
async function legacySources(c: Config, signal: AbortSignal): Promise<Source[]> {
  const context = await request(c, '/bundles/' + c.bundle_id + '/context', signal);
  const sources: Source[] = [];
  for (const model of context.models) {
    if (typeof model.name !== 'string' || !identifier.test(model.name)) continue;
    const dimensions: Dimension[] = [];
    const measures: Measure[] = [];
    for (const col of model.columns) {
      if (col.relationship || typeof col.name !== 'string' || !identifier.test(col.name)) continue;
      const description = String(col.description ?? '').slice(0, 400);
      if (/^(varchar|char|string|text)\b/i.test(col.type)) {
        dimensions.push({ id: col.name, label: col.name, description, fields: [col.name], labels: [col.name],
          parents: [], identity_scope: 'global' });
      } else if (/^(double|float|integer|int|bigint|decimal|numeric|real|smallint)\b/i.test(col.type)) {
        for (const operation of ['avg', 'count']) {
          measures.push({ id: col.name + '.' + operation, label: operation + '(' + col.name + ')',
            field: col.name, description, operation, population: col.name, required_dimensions: [] });
        }
      }
    }
    if (measures.length) sources.push({ object: model.name, dimensions, measures, grain: [], capabilities: [] });
  }
  return sources;
}

async function bundleCatalog(c: Config, signal: AbortSignal) {
  const data = await request(c, '/bundles/' + c.bundle_id + '/semantic-catalog', signal);
  requireValid(data.schema_version === 2 && Array.isArray(data.sources));
  const available: Source[] = data.sources.length ? data.sources : await legacySources(c, signal);
  const sources = available.filter(usableSource).map(source => ({
    source: source.object,
    measures: source.measures.map(({ id, label }) => ({ id, label })),
  }));
  requireValid(sources.length, '该语义模型没有可用指标');
  return { catalog: 'bundle', model: c.bundle_id, executionConfigured: !!(c.binding_id || c.source_id), sources, measures: [] as Measure[] };
}

async function gatewayCall(binding: Binding, tool: string, args: Record<string, unknown>, signal: AbortSignal) {
  const c = binding.config;
  const response = await fetch(c.url + '/api/v1/' + tool.slice('semantic_'.length), {
    method: 'POST', redirect: 'error', signal,
    headers: { authorization: 'Bearer ' + c.token, 'content-type': 'application/json' },
    body: JSON.stringify({ session: binding.remoteSession, bundle_id: c.bundle_id, manifest_hash: c.manifest_hash,
      model: c.model, policy: c.policy, args }),
  });
  if (response.status === 409) throw new SemanticError(stale, 409);
  if ([401, 403].includes(response.status)) throw new SemanticError(denied, 403);
  const data = await response.json();
  requireValid(response.ok && data.ok, '数据网关拒绝请求，请核对授权、筛选范围与指标口径');
  requireValid(data.manifest_hash === c.manifest_hash && data.bundle_id === c.bundle_id, stale, 409);
  return data.result as Record<string, unknown>;
}

async function sourceFor(c: Config, signal: AbortSignal): Promise<Source> {
  const data = await request(c, '/bundles/' + c.bundle_id + '/semantic-catalog?objects=' + c.model, signal);
  if (c.scope === 'bundle' && data.schema_version === 2 && data.sources?.length === 0) {
    const full = await request(c, '/bundles/' + c.bundle_id + '/semantic-catalog', signal);
    if (full.schema_version === 2 && full.sources?.length === 0) data.sources = await legacySources(c, signal);
  }
  const source: Source = data.sources?.find((s: Source) => s.object === c.model);
  requireValid(data.schema_version === 2 && source, '没有已发布的 V2 指标，请配置 V2 或显式指定兼容模板字段');
  const dimensions = source.dimensions.filter(d => !c.dimensions || c.dimensions.includes(d.id));
  const measures = source.measures.filter(m => (!c.measures || c.measures.includes(m.id)) &&
    m.required_dimensions.every(id => dimensions.some(d => d.id === id)));
  requireValid(measures.length > 0, '没有可用指标，请检查维度和指标授权');
  return { ...source, dimensions, measures,
    capabilities: source.capabilities.filter(cap => cap.measures.every(id => measures.some(m => m.id === id))) };
}

function field(name: string) {
  requireValid(typeof name === 'string' && identifier.test(name), '字段名不受支持');
  return name;
}
function literal(value: Row[number]) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  requireValid(typeof value === 'string' && safeValue.test(value), '不支持该维度键格式');
  return "'" + value + "'";
}
function list(value: unknown, max = 8): string[] {
  if (value === undefined) return [];
  requireValid(Array.isArray(value) && value.length <= max && new Set(value).size === value.length &&
    value.every(v => typeof v === 'string'), '请提供不重复的标识列表');
  return value;
}

function expression(m: Measure) {
  const f = field(m.field);
  switch (m.operation) {
    case 'identity': return f;
    case 'avg': case 'sum': case 'min': case 'max': case 'count': return m.operation.toUpperCase() + '(' + f + ')';
    case 'count_distinct': return 'COUNT(DISTINCT ' + f + ')';
    case 'weighted_mean': {
      const w = field(m.weight_field!);
      return '1.0 * SUM(' + f + ' * ' + w + ') / NULLIF(SUM(CASE WHEN ' + f + ' IS NOT NULL THEN ' + w + ' END), 0)';
    }
    default: throw new SemanticError('不支持该计算方式');
  }
}

function where(predicates: string[], config: Config) {
  if (!predicates.length) return '';
  // Keep bound query filters visible to the database optimizer for predicate pushdown.
  if (config.binding_id) return ' WHERE ' + predicates.join(' AND ');
  // Older standalone executors reject AND. Preserve their compatibility path.
  return ' WHERE ' + predicates.reduce((a, b) => '(CASE WHEN ' + a + ' THEN ' + b + ' ELSE FALSE END)');
}

async function queryV2(binding: Binding, tool: unknown, args: Record<string, unknown>, signal: AbortSignal) {
  const { config: c, entities } = binding;
  const source = await sourceFor(c, signal);
  const dimension = (id: unknown) => {
    const d = source.dimensions.find(item => item.id === id);
    requireValid(d, '未知或未授权的维度，请先查看目录');
    return d;
  };
  const filters = list(args.filters).map(ref => {
    const selection = entities.get(ref);
    requireValid(selection && selection.source === c.model, '筛选引用失效或来源不匹配，请重新查询候选');
    return selection;
  });
  const filtered = new Set(filters.map(f => f.dimension));
  requireValid(filtered.size === filters.length, '同一维度只允许选择一个值');
  const predicates = filters.flatMap(f => {
    const keys = dimension(f.dimension).fields;
    requireValid(keys.length === f.values.length, stale);
    return keys.map((k, i) => field(k) + ' = ' + literal(f.values[i]));
  });
  const requireParents = (d: Dimension) => {
    if (d.identity_scope !== 'global') requireValid(d.parents.every(p => filtered.has(p)), '请先确认上级维度');
  };
  for (const f of filters) {
    requireParents(dimension(f.dimension));
    for (const [id, values] of f.parents) {
      const parent = filters.find(candidate => candidate.dimension === id);
      requireValid(parent && JSON.stringify(parent.values) === JSON.stringify(values),
        '上级维度已变更，请重新查询下级候选');
    }
  }
  if (tool === 'semantic_resolve') {
    const d = dimension(args.dimension);
    requireParents(d);
    const lookup = d.candidate_source;
    // Cross-object lookup needs its own permission grant. Stay on the approved object.
    const own = lookup?.object === c.model ? lookup : d;
    const keys = own.fields.map(field);
    requireValid(keys.length === d.fields.length && keys.length > 0, '候选键配置错误');
    const fields = [...keys, ...own.labels.map(field)];
    const text = args.text;
    requireValid(typeof text === 'string' && (text === '*' || (text.trim() && safeValue.test(text))), '请输入简单关键词或 *');
    if (text !== '*') predicates.push((fields[keys.length] || keys[0]) + " LIKE '%" + text.replaceAll('_', '!_') + "%' ESCAPE '!'");
    const select = fields.map((f, i) => f + ' AS k' + i);
    const sql = 'SELECT DISTINCT ' + select.join(', ') + ' FROM ' + c.model + where(predicates, c) +
      ' ORDER BY ' + keys.map((_, i) => 'k' + i).join(', ') + ' LIMIT 21';
    const result = await execute(c, sql, 21, signal);
    if (result.planned) return plannedOnly(result.planId);
    requireValid(result.columns.join() === fields.map((_, i) => 'k' + i).join());
    const candidates = [];
    for (const row of result.rows.slice(0, 20)) {
      requireValid(row.length === fields.length);
      const values = row.slice(0, keys.length);
      if (values.includes(null)) continue;
      values.forEach(literal);
      const label = (row.slice(keys.length).filter(Boolean).join(' · ') || values.join(' · ')).slice(0, 200);
      const ref = randomUUID();
      const parents = new Map<string, Row>();
      if (d.identity_scope !== 'global') {
        for (const parent of filters.filter(f => d.parents.includes(f.dimension))) {
          parents.set(parent.dimension, parent.values);
          for (const [key, keys] of parent.parents) parents.set(key, keys);
        }
      }
      entities.set(ref, { source: c.model, dimension: d.id, values, label, parents });
      if (entities.size > 300) entities.delete(entities.keys().next().value!);
      candidates.push({ label, ref });
    }
    return { candidates, dimension: d.id, truncated: result.truncated || result.rows.length > 20 };
  }
  const groups = list(args.group_by, 4).map(dimension);
  const ids = list(args.measures);
  requireValid(ids.length > 0, '请选择至少一个指标');
  const measures = ids.map(id => {
    const m = source.measures.find(item => item.id === id);
    requireValid(m, '未知或未授权的指标');
    requireValid(m.required_dimensions.every(key => filtered.has(key) || groups.some(d => d.id === key)),
      '缺少必需维度：' + m.required_dimensions.join(', '));
    return m;
  });
  const direct = measures.some(m => m.operation === 'identity');
  requireValid(!direct || (measures.every(m => m.operation === 'identity') &&
    source.grain.every(k => filtered.has(k) || groups.some(d => d.id === k))), '原值指标必须保留完整粒度且不可与聚合混用');
  requireValid(new Set(measures.map(m => m.population)).size === 1, '不能合并不同统计人群');
  const groupFields = new Map<string, string>();
  for (const d of groups) {
    requireParents(d);
    for (const key of [...d.fields, ...d.labels]) groupFields.set(field(key), d.label + ' · ' + key);
  }
  const dimensions = [...groupFields.keys()];
  const cols = [...dimensions.map((f, i) => f + ' AS g' + i), ...measures.map((m, i) => expression(m) + ' AS m' + i)];
  const limit = args.limit ?? 50;
  requireValid(typeof limit === 'number' && Number.isInteger(limit) && limit > 0 && limit <= 500, '返回行数须在 1 至 500 之间');
  const sort = args.order_by === undefined ? -1 : ids.indexOf(String(args.order_by));
  requireValid(args.order_by === undefined || sort >= 0, '排序指标必须在查询指标中');
  const direction = args.direction ?? 'desc';
  requireValid(direction === 'asc' || direction === 'desc', '排序方向无效');
  const rank = args.rank === true;
  requireValid(!rank || (sort >= 0 && groups.length > 0 && source.capabilities.some(cap =>
    cap.operations.includes('rank') && cap.measures.includes(ids[sort]))), '该指标没有发布排名能力，或缺少分组和排序指标');
  const aliases = [...dimensions.map((_, i) => 'g' + i), ...ids.map((_, i) => 'm' + i)];
  const order = sort >= 0 ? ['m' + sort + ' ' + direction] : [];
  let sql = 'SELECT ' + cols.join(', ') + ' FROM ' + c.model + where(predicates, c) +
    (dimensions.length && !direct ? ' GROUP BY ' + dimensions.join(', ') : '');
  if (rank) {
    sql = 'SELECT ' + aliases.join(', ') + ', RANK() OVER (ORDER BY ' + order[0] + ') AS rank_no FROM (' +
      sql + ') ranked WHERE m' + sort + ' IS NOT NULL';
    aliases.push('rank_no');
  }
  order.push(...dimensions.map((_, i) => 'g' + i));
  if (order.length) sql += ' ORDER BY ' + order.join(', ');
  const result = await execute(c, sql + ' LIMIT ' + (limit + 1), limit + 1, signal);
  if (result.planned) return plannedOnly(result.planId);
  requireValid(result.columns.join() === aliases.join() && result.rows.every(row => row.length === aliases.length));
  return {
    columns: [...groupFields.values(), ...measures.map(m => m.label), ...(rank ? ['排名'] : [])],
    rows: result.rows.slice(0, limit), truncated: result.truncated || result.rows.length > limit,
    filters: filters.map(f => dimension(f.dimension).label + ' = ' + f.label),
    definitions: measures.map(m => [m.id, m.label, m.description, m.operation, m.population].join(' · ')),
    executionId: result.executionId, planId: result.planId,
  };
}

function plannedOnly(planId: string) {
  return { status: 'planned_only', planId, message: '仅完成规划，未配置执行源，无法返回业务数字。' };
}

async function run(binding: Binding, tool: unknown, args: Record<string, unknown>, signal: AbortSignal) {
  const { config: c, choices } = binding;
  requireValid(['semantic_discover', 'semantic_resolve', 'semantic_query'].includes(String(tool)), denied);
  if (c.gateway) return gatewayCall(binding, tool as string, args, signal);
  if (c.scope === 'bundle') {
    if (tool === 'semantic_discover' && args.source === undefined) return bundleCatalog(c, signal);
    requireValid(typeof args.source === 'string' && identifier.test(args.source),
      '请先用 semantic_discover 查看模型目录，再指定其中的 source');
    // sourceFor verifies this object against the pinned catalog before any SQL is planned.
    const config: Config = { ...c, model: args.source };
    if (tool === 'semantic_discover') return catalog(config, signal);
    const result = await queryV2({ ...binding, config }, tool, args, signal);
    return { ...result, source: config.model };
  }
  requireValid(args.source === undefined || args.source === c.model, '该连接仅授权指定的数据来源');
  if (tool === 'semantic_discover') return catalog(c, signal);
  if (!c.dimension) return queryV2(binding, tool, args, signal);
  if (tool === 'semantic_resolve') {
    const text = args.text;
    requireValid(typeof text === 'string' && (text === '*' || (text.trim() && safeValue.test(text))),
      '请输入维度关键词或 *，仅支持文字、数字、空格、点、下划线和连字符');
    // Reject quotes, escapes and SQL wildcards. Treat underscore as a literal.
    // LIKE already excludes nulls.
    const filter = text === '*' ? ' IS NOT NULL' : " LIKE '%" + text.replaceAll('_', '!_') + "%' ESCAPE '!'";
    const result = await execute(c, 'SELECT DISTINCT ' + c.dimension + ' AS entity_key FROM ' + c.model +
      ' WHERE ' + c.dimension + filter + ' ORDER BY entity_key LIMIT 21', 21, signal);
    if (result.planned) return plannedOnly(result.planId);
    requireValid(result.columns?.length === 1 && result.columns[0] === 'entity_key');
    const candidates = result.rows.slice(0, 20).map(row => {
      requireValid(row.length === 1 && typeof row[0] === 'string' && safeValue.test(row[0]),
        '当前模板只支持简单文本维度');
      const ref = randomUUID();
      choices.set(ref, row[0]);
      if (choices.size > 200) choices.delete(choices.keys().next().value!);
      return { label: row[0], ref };
    });
    return { candidates, truncated: result.truncated || result.rows.length > 20 };
  }
  requireValid(tool === 'semantic_query', denied);
  const key = typeof args.ref === 'string' && choices.get(args.ref);
  requireValid(key && safeValue.test(key), '候选引用无效，请在当前会话重新选择');
  const result = await execute(c, 'SELECT AVG(' + c.value + ') AS valid_avg, COUNT(' + c.value +
    ') AS valid_count FROM ' + c.model + ' WHERE ' + c.dimension + " = '" + key + "'", 1, signal);
  if (result.planned) return plannedOnly(result.planId);
  requireValid(!result.truncated && result.rows.length === 1 && result.rows[0].length === 2 &&
    result.columns?.join(',') === 'valid_avg,valid_count');
  const [avg, count] = result.rows[0];
  requireValid((typeof count === 'number' || typeof count === 'string') &&
    /^\d+$/.test(String(count)) && Number.isSafeInteger(Number(count)) &&
    (Number(count) === 0 ? avg === null : (typeof avg === 'number' || typeof avg === 'string') &&
      String(avg).trim() && Number.isFinite(Number(avg))));
  return {
    dimension: c.dimension, label: key, value: c.value, valid_avg: avg, valid_count: Number(count),
    planId: result.planId, executionId: result.executionId, truncated: false,
  };
}

export interface SemanticSnapshot {
  id: string;
  version: string;
  dataset: string;
  time: string;
  columns: string[];
  rows: Row[];
  details: string[];
  truncated: boolean;
}

export class DataSemanticHost {
  private readonly bindings = new Map<string, Binding>();
  private readonly pending = new Map<string, string>();

  revoke(id?: string, grant?: string) {
    if (id === undefined) {
      this.pending.clear();
      for (const key of this.bindings.keys()) this.revoke(key);
      return;
    }
    const binding = this.bindings.get(id);
    if (grant !== undefined && grant !== binding?.grant) return;
    this.pending.delete(id);
    binding?.controller.abort();
    this.bindings.delete(id);
  }

  async bind(id: string, file: string, check?: () => void, managed?: Config) {
    for (const [key, b] of this.bindings) if (b.expires <= Date.now()) this.revoke(key);
    const previous = this.bindings.get(id);
    this.revoke(id);
    const grant = randomUUID();
    this.pending.set(id, grant);
    let config: Config;
    try {
      config = managed ? validateConfig(managed) : await readConfig(file);
      requireValid(this.pending.get(id) === grant, denied);
    } finally {
      if (this.pending.get(id) === grant) this.pending.delete(id);
    }
    const prior = previous && JSON.stringify(previous.config) === JSON.stringify(config) ? previous : undefined;
    check?.();
    this.bindings.set(id, { id, config, managed: !!managed, file, check, grant, choices: new Map(prior?.choices), entities: new Map(prior?.entities),
      remoteSession: prior?.remoteSession ?? randomUUID(), snapshot: prior?.snapshot,
      controller: new AbortController(), expires: Date.now() + 900_000 });
    return grant;
  }

  has(id: string) { return this.bindings.has(id); }

  summary(id: string) {
    const b = this.bindings.get(id);
    return b ? { model: b.config.model, v2: !b.config.dimension, version: b.config.manifest_hash.slice(0, 12),
      ...(b.config.scope ? { scope: b.config.scope } : {}) } : undefined;
  }

  async snapshot(id: string, file: string) {
    const b = this.bindings.get(id);
    if (!b?.snapshot || b.file !== file || b.expires <= Date.now()) return null;
    const result = b.snapshot;
    await this.dispatch({ sessionId: id, grant: b.grant, tool: 'semantic_discover' }, new AbortController().signal);
    requireValid(result === b.snapshot, denied);
    return result;
  }

  async dispatch(body: Record<string, unknown>, disconnect: AbortSignal) {
    const binding = this.bindings.get(String(body.sessionId));
    requireValid(binding && binding.expires > Date.now() && body.sessionId === binding.id && body.grant === binding.grant, denied);
    const signal = AbortSignal.any([disconnect, binding.controller.signal, AbortSignal.timeout(45000)]);
    try {
      const valid = () => this.bindings.get(binding.id) === binding && binding.expires > Date.now() && !signal.aborted;
      const check = async () => {
        requireValid((binding.managed || JSON.stringify(await readConfig(binding.file)) === JSON.stringify(binding.config)) && valid(), denied);
        binding.check?.();
      };
      await check();
      const result: Record<string, unknown> = await run(binding, body.tool, (body.args ?? {}) as Record<string, unknown>, signal);
      await check();
      if (body.tool === 'semantic_query' && typeof result.executionId === 'string') {
        const c = binding.config;
        const snapshot: SemanticSnapshot = {
          id: randomUUID(), dataset: c.bundle_id + ' / ' + (c.scope ? result.source : c.model), version: c.manifest_hash,
          time: new Date().toISOString(), truncated: result.truncated === true,
          columns: (result.columns ?? [c.dimension, '均值', '非空记录数']) as string[],
          rows: (result.rows ?? [[result.label, result.valid_avg, result.valid_count]]) as Row[],
          details: [String(result.planId), result.executionId,
            ...(Array.isArray(result.definitions) ? result.definitions : [c.value + ' · AVG / COUNT']),
            ...(Array.isArray(result.filters) ? result.filters : [])],
        };
        binding.snapshot = snapshot;
        return { ...result, result_id: snapshot.id, queried_at: snapshot.time, version: snapshot.version };
      }
      return result;
    } catch (error) {
      if (error instanceof SemanticError) throw error;
      throw new SemanticError(signal.aborted ? 'DataSemantic 请求已取消或超时' : unavailable, signal.aborted ? 504 : 503);
    }
  }
}
