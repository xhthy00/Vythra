import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CircleStackIcon,
  ExclamationTriangleIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSelector } from 'react-redux';

import type { SemanticRequest, SemanticView } from '../../../shared/dshEngine/semantic';
import { i18nService } from '../../services/i18n';
import type { RootState } from '../../store';

export interface SemanticDataControlProps {
  /** Cowork session id; omit for connection and task management only. */
  sessionId?: string;
  /** Flips when a turn starts or ends; the control re-reads the binding state then. */
  isStreaming?: boolean;
  navClass?: string;
  disabled?: boolean;
}

type Catalog = NonNullable<SemanticView['catalog']>;
type Snapshot = NonNullable<SemanticView['snapshot']>;

const t = (key: string) => i18nService.t(key);
const toast = (message: string) => {
  window.dispatchEvent(new CustomEvent('app:showToast', { detail: message }));
};
const cell = (value: string | number | null) => (value === null ? '—' : String(value));

function ModelDetails({ dataset }: { dataset: NonNullable<SemanticView['datasets']>[number] }) {
  return <>
    <div className="truncate text-[13px] text-foreground">{dataset.name}</div>
    <div className="truncate text-[11px] text-secondary">
      {dataset.model} · {dataset.version.slice(0, 12)} ·{' '}
      {dataset.gateway ? t('semanticDataGateway') : t('semanticDataDirect')}
    </div>
  </>;
}

const CatalogView: React.FC<{ catalog: Catalog; onClose: () => void }> = ({ catalog, onClose }) => (
  <div className="rounded-lg border border-border bg-surface-raised/50 p-2.5 text-xs">
    <div className="flex items-center justify-between">
      <span className="font-medium text-foreground">{t('semanticDataMeasures')}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label={t('semanticDataClose')}
        className="rounded p-0.5 text-secondary hover:text-foreground"
      >
        <XMarkIcon className="h-3.5 w-3.5" />
      </button>
    </div>
    {!catalog.executionConfigured && (
      <p className="mt-1 text-warning">{t('semanticDataNoExecution')}</p>
    )}
    {catalog.template && <p className="mt-1 text-secondary">{catalog.template}</p>}
    {catalog.definition && <p className="mt-1 text-secondary">{catalog.definition}</p>}
    {catalog.model && (
      <p className="mt-1 text-secondary">
        {t('semanticDataModel')}: {catalog.model}
        {catalog.grain?.length ? ` · ${t('semanticDataGrain')}: ${catalog.grain.join(', ')}` : ''}
      </p>
    )}
    {catalog.sources?.map(item => (
      <details key={item.source} className="mt-2">
        <summary className="cursor-pointer break-all">{item.source} ({item.measures.length})</summary>
        {item.measures.map(m => <p className="ml-3 mt-1" key={m.id}>{m.label} · {m.id}</p>)}
      </details>
    ))}
    <ul className="mt-1.5 space-y-1">
      {catalog.measures.map(measure => (
        <li key={measure.id}>
          <span className="font-medium text-foreground">{measure.label ?? measure.id}</span>
          <span className="text-secondary">
            {' · '}{measure.id} · {measure.operation}
            {measure.population ? ` · ${t('semanticDataPopulation')} ${measure.population}` : ''}
            {measure.required_dimensions?.length
              ? ` · ${t('semanticDataRequiredDimensions')} ${measure.required_dimensions.join(', ')}`
              : ''}
          </span>
          {measure.description && <div className="text-secondary">{measure.description}</div>}
        </li>
      ))}
    </ul>
    {Boolean(catalog.dimensions?.length) && (
      <>
        <div className="mt-2 font-medium text-foreground">{t('semanticDataDimensions')}</div>
        <ul className="mt-1 space-y-0.5">
          {catalog.dimensions?.map(dimension => (
            <li key={dimension.id}>
              <span className="text-foreground">{dimension.label}</span>
              <span className="text-secondary">
                {' · '}{dimension.id}
                {dimension.parents?.length ? ` ← ${dimension.parents.join(', ')}` : ''}
              </span>
            </li>
          ))}
        </ul>
      </>
    )}
    {Boolean(catalog.capabilities?.length) && (
      <p className="mt-2 text-secondary">
        {t('semanticDataCapabilities')}:{' '}
        {catalog.capabilities?.map(capability => `${capability.id}(${capability.operations.join('/')})`).join(' · ')}
      </p>
    )}
  </div>
);

export const SnapshotView: React.FC<{ snapshot: Snapshot }> = ({ snapshot }) => (
  <div className="mt-2 space-y-2 px-2">
    <p className="break-all text-[11px] text-secondary">
      {snapshot.dataset} · {t('semanticDataVersion')} {snapshot.version.slice(0, 12)} ·{' '}
      {t('semanticDataResultTime')} {new Date(snapshot.time).toLocaleString()}
    </p>
    {snapshot.truncated && <p className="text-[11px] text-warning">{t('semanticDataResultTruncated')}</p>}
    <div className="max-h-48 overflow-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            {snapshot.columns.map((column, index) => (
              <th key={index} className="sticky top-0 bg-surface-raised px-2 py-1 text-left font-medium text-foreground">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {snapshot.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((value, columnIndex) => (
                <td key={columnIndex} className="border-t border-border px-2 py-1 text-foreground">
                  {cell(value)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <details className="text-[11px] text-secondary">
      <summary className="cursor-pointer">{t('semanticDataResultDetails')}</summary>
      <ul className="mt-1 space-y-0.5">
        {snapshot.details.map((detail, index) => (
          <li key={index} className="break-all">{detail}</li>
        ))}
      </ul>
    </details>
  </div>
);


type ConnectionAction = Omit<SemanticRequest, 'agent' | 'session'>;
function ConnectionForm({ busy, run, saved, cancel }: {
  busy: boolean;
  run: (req: ConnectionAction, after: (view: SemanticView) => void) => Promise<void>;
  saved: () => void;
  cancel?: () => void;
}) {
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [gateway, setGateway] = useState(false);
  const [options, setOptions] = useState<SemanticView['options']>();
  const [index, setIndex] = useState(0);
  const option = options?.[index];
  const reset = () => { setOptions(undefined); setIndex(0); };
  const field = 'mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-[13px] text-foreground focus:border-primary focus:outline-none';
  const connection = { url: url.trim(), token: token.trim(), gateway };
  return (
    <form autoComplete="off" onSubmit={event => {
      event.preventDefault();
      if (busy || !connection.url || !connection.token) return;
      if (!option) {
        setOptions(undefined);
        void run({ action: 'discover', connection }, next => setOptions(next.options));
      } else {
        void run({ action: 'configure', connection, option },
          next => { if (next.saved) saved(); });
      }
    }}>
      <fieldset disabled={busy} className="min-w-0 space-y-3 px-1 py-1 text-xs text-secondary">
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3">
          <label>{t('semanticDataMode')}
            <select className={field} value={gateway ? 'gateway' : 'direct'}
              onChange={e => { reset(); setGateway(e.target.value === 'gateway'); }}>
              <option value="direct">{t('semanticDataDirect')}</option>
              <option value="gateway">{t('semanticDataGateway')}</option>
            </select>
          </label>
          <label>{t('semanticDataUrl')}
            <input className={field} type="url" required placeholder={gateway ? 'https://semantic.example.com' : 'http://127.0.0.1:8090'}
              value={url} onChange={e => { reset(); setUrl(e.target.value); }} />
          </label>
        </div>
        <label className="block">{t('semanticDataKey')}
          <input className={field} type="password" autoComplete="new-password" required maxLength={512}
            value={token} onChange={e => { reset(); setToken(e.target.value); }} />
        </label>
        <p>{t('semanticDataHint')}</p>
        {options && <p role="status" className="text-primary">{t(option ? 'semanticDataReady' : 'semanticDataEmpty')}</p>}
        {option && <>
          <label className="block">{t('semanticDataOptions')} ({options?.length})
            <select className={field} value={index} onChange={e => setIndex(Number(e.target.value))}>
              {options?.map((o, i) => <option key={i} value={i}>{o.bundle_id}</option>)}
            </select>
          </label>
          {gateway && !option.scope && <p>{t('semanticDataRestricted')} · {option.model}</p>}
          <div className="text-[11px]" title={option.manifest_hash}>{t('semanticDataVersion')} · {option.manifest_hash.slice(0, 12)}</div>
          {!gateway && <p className={option.binding_id ? 'text-primary' : 'text-warning'}>
            {t(option.binding_id ? 'semanticDataBound' : 'semanticDataNoExecution')}
          </p>}
        </>}
        <div className="flex justify-end gap-2 border-t border-border pt-3">
          {cancel && <button type="button" className="rounded-lg px-4 py-2 hover:bg-surface-raised" onClick={cancel}>{t('semanticDataCancel')}</button>}
          <button type="submit" disabled={!connection.url || !connection.token || busy}
            className="rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-white disabled:opacity-50">
            {t(busy ? 'semanticDataWorking' : option ? 'semanticDataSave' : 'semanticDataTest')}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

/**
 * Business-data entry in the sidebar: manages connections, picks the model
 * for the current session, authorizes scheduled tasks, and shows or
 * exports the last query result. Every action goes through the main process,
 * which owns the credentials and the binding; nothing here reaches the service.
 */
const SemanticDataControl: React.FC<SemanticDataControlProps & {
  rowName: string | null;
  setRowName: (name: string | null) => void;
}> = ({
  rowName,
  setRowName,
  sessionId,
  isStreaming = false,
  navClass,
  disabled = false,
}) => {
  const agentId = useSelector((state: RootState) => state.agent.currentAgentId);
  const invoke = typeof window === 'undefined' ? undefined : window.electron?.dshHost?.semantic;

  const [view, setView] = useState<SemanticView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const epoch = useRef(0);
  useLayoutEffect(() => () => { epoch.current++; }, []);
  const panelRef = useRef<HTMLDialogElement>(null);
  const announcedIssue = useRef<string | null>(null);

  const call = useCallback(async (request: SemanticRequest) => {
    if (!invoke) return null;
    const generation = epoch.current;
    try {
      const next = await invoke(request);
      if (generation !== epoch.current) return null;
      if (next.error) {
        setError(next.error);
        return null;
      }
      if ((request.action === 'discover' && (!Array.isArray(next.options) ||
          (!request.connection?.gateway && next.options.some(o => !o.scope)))) ||
          (request.action === 'configure' && next.saved !== true)) {
        setError(t('semanticDataRestart'));
        return null;
      }
      setError(null);
      // Every action answers with the workspace state; result-only replies must not drop it.
      if (next.datasets || request.action === 'list') {
        setRowName(next.datasets?.find(item => item.id === next.selected)?.name ?? '');
      }
      if (['select', 'forget', 'configure', 'task'].includes(request.action)) {
        window.dispatchEvent(new Event('app:semanticSelectionChanged'));
      }
      setView(current => (next.datasets ? next : { ...current, ...next }));
      return next;
    } catch (failure) {
      if (generation !== epoch.current) return null;
      setError(failure instanceof Error ? failure.message : t('semanticDataUnavailable'));
      return null;
    }
  }, [invoke, setRowName]);

  const refresh = useCallback(async () => {
    if (!invoke) return;
    const generation = epoch.current;
    const next = await call({ action: 'list', session: sessionId, agent: agentId, task: 'show' });
    if (generation !== epoch.current) return;
    if (!next) {
      setRowName(null);
      return;
    }
    const issue = next.issue ?? null;
    if (issue && issue !== announcedIssue.current) toast(`${t('semanticDataUnavailable')}：${issue}`);
    announcedIssue.current = issue;
  }, [invoke, call, sessionId, agentId, setRowName]);

  useEffect(() => {
    void refresh();
    window.addEventListener('app:semanticDefaultChanged', refresh);
    return () => window.removeEventListener('app:semanticDefaultChanged', refresh);
  }, [refresh, isStreaming]);

  const run = useCallback(async (
    request: Omit<SemanticRequest, 'agent' | 'session'>,
    after?: (next: SemanticView) => void,
  ) => {
    setBusy(true);
    const next = await call({ ...request, session: sessionId, agent: agentId });
    setBusy(false);
    if (next && after) after(next);
  }, [call, sessionId, agentId]);

  const loadResult = useCallback(() => {
    if (!sessionId) return;
    setSnapshot(null);
    void run({ action: 'result' }, next => setSnapshot(next.snapshot ?? null));
  }, [run, sessionId]);

  const visible = rowName !== null;
  useLayoutEffect(() => {
    const dialog = panelRef.current;
    if (!open || !dialog) return;
    dialog.showModal?.();
    return () => dialog.close?.();
  }, [open, visible]);

  const datasets = useMemo(() => view?.datasets ?? [], [view]);
  const selected = view && rowName;
  const locked = view?.locked;
  const label = t('semanticDataLabel');

  if (!invoke || !visible) return null;

  const panel = open && view
    ? createPortal(
        <dialog
          ref={panelRef}
          onCancel={() => setOpen(false)}
          onClick={event => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
          role="dialog"
          aria-label={t('semanticDataLabel')}
          className="m-auto w-[min(560px,94vw)] overflow-hidden rounded-2xl border border-border bg-surface p-0 text-foreground shadow-popover backdrop:bg-black/25"
        >
          <div className="flex max-h-[85vh] flex-col">
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <div className="text-sm font-medium text-foreground">{t('semanticDataLabel')}</div>
                <div className="text-xs text-secondary">
                  {t(!sessionId ? 'semanticDataManage' : locked ? 'semanticDataLocked' : 'semanticDataSession')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t('semanticDataClose')}
                className="rounded-lg p-1 text-secondary transition-colors hover:bg-surface-raised hover:text-foreground"
              >
                <XMarkIcon className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
              {error && (
                <div role="alert" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  {error}
                </div>
              )}
              {view.issue && (
                <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  {t('semanticDataUnavailable')}：{view.issue}
                </div>
              )}

              {(adding || !datasets.length) && (
                <ConnectionForm busy={busy} run={run}
                  cancel={datasets.length ? () => { setAdding(false); setError(null); } : undefined}
                  saved={() => { setAdding(false); setCatalog(null); toast(t('semanticDataSaved')); }} />
              )}
              {datasets.length > 0 && !adding && <div className="space-y-1">
                {sessionId && <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={!view.selected}
                  disabled={busy}
                  onClick={() => void run({ action: 'select', dataset: '' }, () => {
                    setCatalog(null);
                    setSnapshot(null);
                  })}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
                    !view.selected ? 'bg-surface-raised text-foreground' : 'text-foreground hover:bg-surface-raised'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{t('semanticDataNone')}</span>
                </button>}
                {datasets.map(dataset => (
                  <div
                    key={dataset.id}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 ${
                      dataset.id === view.selected ? 'bg-surface-raised' : 'hover:bg-surface-raised'
                    }`}
                  >
                    {sessionId ? <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={dataset.id === view.selected}
                      disabled={busy || (Boolean(locked) && locked !== dataset.id)}
                      onClick={() => void run({ action: 'select', dataset: dataset.id }, () => {
                        setCatalog(null);
                        setSnapshot(null);
                      })}
                      className="min-w-0 flex-1 text-left disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <ModelDetails dataset={dataset} />
                    </button> : <>
                      <div className="min-w-0 flex-1"><ModelDetails dataset={dataset} /></div>
                      {dataset.id === view.selected && (
                        <span className="text-[11px] text-primary">{t('semanticDataAgentDefault')}</span>
                      )}
                    </>}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run({ action: 'inspect', dataset: dataset.id }, next => {
                        if (next.catalog) setCatalog(next.catalog);
                      })}
                      className="shrink-0 rounded px-1.5 py-1 text-[11px] text-secondary transition-colors hover:bg-surface hover:text-foreground"
                    >
                      {t('semanticDataInspect')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run({ action: 'forget', dataset: dataset.id }, () => { setCatalog(null); setSnapshot(null); })}
                      className="shrink-0 rounded px-1.5 py-1 text-[11px] text-secondary transition-colors hover:bg-surface hover:text-foreground"
                    >
                      {t('semanticDataForget')}
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { setError(null); setCatalog(null); setAdding(true); }}
                  className="w-full rounded-lg border border-dashed border-border px-3 py-2 text-[13px] text-primary hover:bg-surface-raised"
                >
                  + {t('semanticDataAdd')}
                </button>
              </div>}

              {catalog && <CatalogView catalog={catalog} onClose={() => setCatalog(null)} />}

              {!adding && datasets.length > 0 && Boolean(view.tasks?.length) && (
                <div className="border-t border-border pt-3">
                  <div className="px-2.5 text-xs font-medium text-foreground">{t('semanticDataTasks')}</div>
                  <p className="px-2.5 text-[11px] text-secondary">{t('semanticDataTasksHint')}</p>
                  <div className="mt-1 space-y-1">
                    {view.tasks?.map(task => (
                      <label key={task.id} className="flex items-center gap-2 px-2.5 py-1 text-xs">
                        <span className="min-w-0 flex-1 truncate text-foreground">{task.name}</span>
                        <select
                          value={task.dataset ?? ''}
                          disabled={busy}
                          onChange={event => void run({ action: 'task', task: task.id, dataset: event.target.value })}
                          className="max-w-[160px] rounded-md border border-border bg-surface px-1.5 py-1 text-xs text-foreground"
                        >
                          <option value="">{t('semanticDataTaskNone')}</option>
                          {datasets.map(dataset => (
                            <option key={dataset.id} value={dataset.id}>{dataset.name}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {sessionId && !adding && datasets.length > 0 && (
                <div className="border-t border-border pt-3">
                  <div className="flex items-center justify-between gap-2 px-2.5">
                    <span className="text-xs font-medium text-foreground">{t('semanticDataResult')}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={loadResult}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-secondary transition-colors hover:bg-surface-raised hover:text-foreground disabled:opacity-50"
                      >
                        <ArrowPathIcon className="h-3 w-3" />
                        {t('semanticDataResultRefresh')}
                      </button>
                      <button
                        type="button"
                        disabled={busy || !snapshot}
                        onClick={() => {
                          if (!snapshot) return;
                          void run({ action: 'export', resultId: snapshot.id }, next => {
                            setSnapshot(next.snapshot ?? null);
                            if (next.saved) toast(t('semanticDataResultExported'));
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-secondary transition-colors hover:bg-surface-raised hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <ArrowDownTrayIcon className="h-3 w-3" />
                        {t('semanticDataResultExport')}
                      </button>
                    </div>
                  </div>
                  {snapshot
                    ? <SnapshotView snapshot={snapshot} />
                    : <p className="px-2.5 py-2 text-xs text-secondary">{t('semanticDataResultEmpty')}</p>}
                </div>
              )}
            </div>
          </div>
        </dialog>,
        document.body,
      )
    : null;

  return (
    <div data-semantic-data-control="true" className="relative w-full min-w-0">
      <button
        type="button"
        disabled={disabled || !view}
        aria-busy={!view}
        onClick={() => {
          if (open) {
            setOpen(false);
            return;
          }
          setAdding(false);
          setError(null);
          setOpen(true);
          loadResult();
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}${selected ? `: ${selected}` : ''}`}
        title={view?.issue
          ? `${t('semanticDataUnavailable')}：${view.issue}`
          : (selected ? `${t('semanticDataSource')}: ${selected}` : label)}
        className={navClass ?? "flex w-full items-center gap-2 rounded-lg px-2 py-2"}
      >
        {view?.issue
          ? <ExclamationTriangleIcon className="h-[17px] w-[17px] shrink-0" />
          : <CircleStackIcon className={`h-[17px] w-[17px] shrink-0 ${rowName ? 'text-primary' : ''}`} />}
        <span className="shrink-0">{label}</span>
        {rowName && <span className="ml-auto min-w-0 truncate text-xs text-secondary">{rowName}</span>}
      </button>
      {panel}
    </div>
  );
};

// Keep only the display name while switching chats. Null hides the row, '' means no binding.
function AccountSemanticDataControl(props: SemanticDataControlProps) {
  const [rowName, setRowName] = useState<string | null>(null);
  const agent = useSelector((state: RootState) => state.agent.currentAgentId);
  return <SemanticDataControl key={JSON.stringify([agent, props.sessionId])} {...props}
    rowName={rowName} setRowName={setRowName} />;
}

export default function ScopedSemanticDataControl(props: SemanticDataControlProps) {
  const owner = useSelector((state: RootState) => state.auth.ownerAccountKey);
  const generation = useSelector((state: RootState) => state.auth.accountGeneration);
  return <AccountSemanticDataControl key={JSON.stringify([owner, generation])} {...props} />;
}
