import { ChevronDownIcon, CircleStackIcon, CodeBracketIcon } from '@heroicons/react/24/outline';
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';

import type { SemanticView } from '../../../shared/dshEngine/semantic';
import { i18nService } from '../../services/i18n';
import type { SubagentSessionSummary } from '../../types/cowork';
import DragHandleIcon from '../icons/DragHandleIcon';
import { SnapshotView } from './SemanticDataControl';
import { ActivityStatusIcon } from './SessionActivityStatusIcon';
import { SessionJobs } from './SessionJobs';
import { saveSessionPanelOrder, useSessionPanelOrder } from './sessionPanelOrder';
import {
  foldedActivities,
  moveSection,
  type PanelContext,
  type PanelEntry,
  panelExtensions,
  panelRevision,
  subscribePanel,
} from './sessionPanelRegistry';
import { useSessionTasks } from './SessionTasks';

export interface PanelOptions {
  agentId?: string;
  fallback?: string;
  streaming?: boolean;
  subagents?: SubagentSessionSummary[];
  onChanges?: () => void;
  onSubagent?: (agent: SubagentSessionSummary) => void;
}
type Props = PanelContext & PanelOptions;
const tr = (zh: string, en: string) => (i18nService.getLanguage?.() === 'en' ? en : zh);
const row = 'session-panel-row';

export function useSessionPanelExtensions({ sessionId, cwd, agentId }: PanelContext) {
  useSyncExternalStore(subscribePanel, panelRevision);
  return panelExtensions({ sessionId, cwd, agentId });
}

function useBusiness({ sessionId, agentId, streaming }: Props) {
  const [view, setView] = useState<SemanticView>();
  useEffect(() => {
    const invoke = window.electron?.dshHost?.semantic;
    if (!invoke || !agentId) return;
    let generation = 0;
    const update = async () => {
      const turn = ++generation;
      // Local saved metadata only. Never fetch a snapshot or catalogue on mount.
      const response = await invoke({ action: 'list', session: sessionId, agent: agentId }).catch(() => undefined);
      if (turn === generation) setView(response);
    };
    void update();
    const events = ['app:semanticSelectionChanged', 'app:semanticDefaultChanged'];
    events.forEach(event => window.addEventListener(event, update));
    return () => {
      generation++;
      events.forEach(event => window.removeEventListener(event, update));
    };
  }, [sessionId, agentId, streaming]);
  return view;
}

function BusinessResult({ sessionId, agentId, dataset }: Props & { dataset: string }) {
  const [result, setResult] = useState<SemanticView>();
  const [loading, setLoading] = useState(false);
  const load = async () => {
    if (result) {
      setResult(undefined);
      return;
    }
    setLoading(true);
    try {
      const next = await window.electron.dshHost.semantic({
        action: 'result',
        session: sessionId,
        agent: agentId || 'main',
      });
      setResult(next.selected === dataset ? next : { error: i18nService.t('semanticDataUnavailable') });
    } catch {
      setResult({ error: i18nService.t('semanticDataUnavailable') });
    } finally {
      setLoading(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className={row}
        disabled={loading}
        onClick={load}
        aria-expanded={!!result}
      >
        <span className="session-panel-content">
          {loading ? '…' : tr('最近一次查询结果', 'Latest query result')}
        </span>
        <span className="session-panel-trailing">
          <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${result ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {result && (
        <div className="max-h-72 overflow-auto text-xs">
          {result.snapshot ? (
            <SnapshotView snapshot={result.snapshot} />
          ) : (
            result.error || tr('暂无查询结果', 'No query results')
          )}
        </div>
      )}
    </>
  );
}

export function SessionSections(props: Props & { onEnvironmentCollapse?: () => void; children: ReactNode; onNotify: (message: string) => void }) {
  const { children, onNotify, onSubagent, onChanges } = props;
  const order = useSessionPanelOrder();
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [drag, setDrag] = useState('');
  const tasks = useSessionTasks();
  const { git, host, team = [] } = tasks?.environment ?? {};
  const business = useBusiness(props);
  const model = business?.datasets?.find(d => d.id === business.selected);
  const extra = useSessionPanelExtensions(props);
  const rows = extra.filter(e => e.slot === 'environment');
  const sections = extra.filter(e => e.slot !== 'environment');
  const agents = [...(props.subagents ?? [])].sort(
    (a, b) =>
      Number(b.status === 'running') - Number(a.status === 'running') ||
      (b.endedAt ?? b.createdAt) - (a.endedAt ?? a.createdAt),
  );
  const shared = [...team].sort((a, b) => {
    const rank = { attention: 0, in_progress: 1, blocked: 2, pending: 3, completed: 4 };
    return rank[a.status] - rank[b.status];
  });
  const jobs = [...(tasks?.jobs ?? [])].sort(
    (a, b) =>
      Number(b.status === 'running' || b.status === 'stopping') -
        Number(a.status === 'running' || a.status === 'stopping') ||
      (b.finishedAt ?? b.startedAt) - (a.finishedAt ?? a.startedAt),
  );
  const groups = [
    {
      id: 'subagents',
      ongoing: agents.filter(a => a.status === 'running').length,
      weights: agents.map(a => (a.status === 'running' ? 3 : 1)),
    },
    {
      id: 'shared-tasks',
      ongoing: shared.filter(t => t.status !== 'completed').length,
      weights: shared.map(a => (a.status === 'completed' ? 1 : 2)),
    },
    {
      id: 'background-jobs',
      ongoing: jobs.filter(j => j.status === 'running' || j.status === 'stopping').length,
      weights: jobs.map(j => (j.status === 'running' || j.status === 'stopping' ? 3 : 1)),
    },
  ];
  const position = (entry: { id: string }) => (order.includes(entry.id) ? order.indexOf(entry.id) : Infinity);
  const folds = foldedActivities(
    groups.filter(g => !collapsed.includes(g.id)).sort((a, b) => position(a) - position(b)),
  );
  const limit = (id: string) => (expanded.includes(id) ? Infinity : (folds.get(id) ?? Infinity));
  const env: PanelEntry = {
    id: 'environment',
    title: i18nService.t('coworkEnvironment'),
    order: 0,
    body: (
      <>
        {children}
        {host && (
          <div className={row} title={host}>
            {tr('执行主机', 'Execution host')} · {host}
          </div>
        )}
        {git && (
          <button className={row} title={tr('查看工作区变更', 'Review workspace changes')} onClick={onChanges}>
            <CodeBracketIcon className="h-4 w-4 shrink-0 text-secondary" />
            <span className="truncate" title={git.branch}>
              {git.branch}
              {git.worktree ? ' · Worktree' : ''}
            </span>
            <span className="ml-auto shrink-0 text-xs text-secondary">
              {git.files}{git.statsIncomplete && <span title={tr('部分文件未计入行数', 'Line counts exclude some files')}>*</span>} {tr('项', 'changes')}
            </span>
            <span className="text-xs text-emerald-600">+{git.additions}</span>
            <span className="text-xs text-red-500">−{git.deletions}</span>
          </button>
        )}
        {rows.map(e => (
          <div key={e.id}>{e.body}</div>
        ))}
      </>
    ),
  };
  const businessStatus = business?.issue ||
    (business?.executionConfigured === undefined
      ? tr('已选择模型', 'Model selected')
      : business.executionConfigured
        ? tr('已配置执行源', 'Execution configured')
        : tr('仅规划', 'Planning only'));
  if (model)
    sections.push({
      id: 'semantic',
      title: i18nService.t('semanticDataLabel'),
      order: 100,
      body: (
        <>
          <div className={row} title={model.name + ' · ' + model.version}>
            <CircleStackIcon className="h-4 w-4 shrink-0" />
            <span className="session-panel-lines">
              <span className="session-panel-content">{model.model}</span>
              <span className="session-panel-detail" title={businessStatus}>{businessStatus}</span>
            </span>
            <span className="session-panel-trailing text-xs">{model.version.slice(0, 8)}</span>
          </div>
          <BusinessResult key={model.id + String(props.streaming)} {...props} dataset={model.id} />
        </>
      ),
    });
  if (agents.length)
    sections.push({
      id: 'subagents',
      title: tr('子 Agent', 'Subagents'),
      order: 200,
      count: agents.length,
      body: agents.slice(0, limit('subagents')).map(a => (
        <button key={a.id} className={row} onClick={() => onSubagent?.(a)} title={a.task || a.label || ''}>
          <span className="session-panel-row-status">
            <ActivityStatusIcon status={a.status === 'running' ? 'running' : a.status === 'done' ? 'done' : 'failed'} />
          </span>
          <span className="truncate">{a.label || a.task || a.agentId || a.id}</span>
          <span className="ml-auto shrink-0 text-xs text-secondary">
            {a.status === 'running'
              ? tr('运行中', 'Running')
              : a.status === 'done'
                ? tr('已完成', 'Done')
                : tr('失败', 'Failed')}
          </span>
        </button>
      )),
    });
  if (shared.length)
    sections.push({
      id: 'shared-tasks',
      title: tr('团队共享任务', 'Shared tasks'),
      order: 250,
      count: shared.length,
      body: shared.slice(0, limit('shared-tasks')).map(task => (
        <details key={task.id}>
          <summary className={row + ' cursor-pointer'}>
            <span className="truncate">{task.subject}</span>
            <span className="ml-auto shrink-0 text-xs text-secondary">
              {
                {
                  pending: tr('等待', 'Waiting'),
                  completed: tr('已完成', 'Done'),
                  in_progress: tr('运行中', 'Running'),
                  blocked: tr('阻塞', 'Blocked'),
                  attention: tr('需处理', 'Attention'),
                }[task.status]
              }
            </span>
          </summary>
          <p className="break-words px-2 py-1 text-xs text-secondary">
            {task.owner ?? tr('未分配', 'Unassigned')} · {task.description || task.subject}
          </p>
        </details>
      )),
    });
  if (jobs.length)
    sections.push({
      id: 'background-jobs',
      title: i18nService.t('coworkBackgroundJobs'),
      order: 300,
      count: jobs.length,
      body: <SessionJobs jobs={jobs.slice(0, limit('background-jobs'))} onNotify={onNotify} />,
    });

  sections.sort((a, b) => position(a) - position(b) || a.order - b.order);
  const ids = sections.map(e => e.id);
  const reorder = (from: string, to: string) => {
    const next = moveSection(ids, from, to);
    if (next === ids) return;
    const saved = [...next, ...order.filter(id => !ids.includes(id))];
    saveSessionPanelOrder(saved);
  };
  const toggle = (items: string[], id: string) =>
    items.includes(id) ? items.filter(k => k !== id) : [...items, id];
  if (children || host || git || rows.length) sections.unshift(env);
  if (!sections.length)
    return <p className="text-xs text-secondary">{tr('暂无会话活动', 'No session activity')}</p>;
  return (
    <div className="session-panel-sections">
      {sections.map(({ id, title, count, body }) => {
        const closed = collapsed.includes(id);
        return (
          <section
            key={id}
            aria-label={title}
            data-section-collapsed={closed ? '' : undefined}
            data-dragging={drag === id || undefined}
            onDragOver={event => {
              if (drag && id !== 'environment') event.preventDefault();
            }}
            onDrop={event => {
              if (drag) {
                event.preventDefault();
                reorder(drag, id);
                setDrag('');
              }
            }}
          >
            <div className="session-panel-head">
              <button
                className="session-panel-title"
                aria-expanded={!closed}
                onClick={() => {
                  if (id === 'environment' && !closed) props.onEnvironmentCollapse?.();
                  setCollapsed(toggle(collapsed, id));
                }}
              >
                <span className="session-panel-title-text">{title}</span>
              </button>
              {!!count && <span className="session-panel-count">{count}</span>}
              <span aria-hidden="true" className="session-panel-fold">
                <ChevronDownIcon className={'h-4 w-4 transition-transform ' + (closed ? '-rotate-90' : '')} />
              </span>
              {id !== 'environment' && ids.length > 1 && (
                <button
                  draggable
                  title={tr('拖动或使用上下键排序', 'Drag or use arrow keys to reorder')}
                  onDragStart={event => {
                    event.dataTransfer.setData('text/plain', id);
                    setDrag(id);
                  }}
                  onDragEnd={() => setDrag('')}
                  onKeyDown={event => {
                    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
                    event.preventDefault();
                    reorder(id, ids[ids.indexOf(id) + (event.key === 'ArrowUp' ? -1 : 1)]);
                  }}
                  className="session-panel-grip"
                >
                  <DragHandleIcon />
                </button>
              )}
            </div>
            {!closed && (
              <>
                {body}
                {folds.has(id) && (
                  <button
                    className={row + ' text-xs text-secondary'}
                    onClick={() => setExpanded(toggle(expanded, id))}
                  >
                    {expanded.includes(id)
                      ? tr('收起', 'Collapse')
                      : tr('展开全部', 'Show all') + ' (' + count + ')'}
                  </button>
                )}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
