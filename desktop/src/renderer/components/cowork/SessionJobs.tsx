import { ChevronDownIcon, StopIcon } from '@heroicons/react/24/solid';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { JOB_LOG_LIMIT, type JobChunk, type SessionJob } from '../../../shared/dshEngine/sessionTasks';
import { copyTextToClipboard } from '../../services/clipboard';
import { i18nService } from '../../services/i18n';
import { formatElapsedDuration } from './messageDisplayUtils';
import { type ActivityStatus, ActivityStatusIcon } from './SessionActivityStatusIcon';
import { useSessionTasks } from './SessionTasks';

interface LogState {
  chunks: JobChunk[];
  truncated: boolean;
  error?: boolean;
}

export function appendLog(previous: LogState, more: JobChunk[], truncated: boolean): LogState {
  const chunks = previous.chunks.concat(more);
  let remaining = JOB_LOG_LIMIT;
  let first = chunks.length;
  while (first > 0 && remaining > 0 && chunks.length - first < 400) {
    const chunk = chunks[--first];
    if (chunk.text.length > remaining) {
      chunks[first] = { ...chunk, text: chunk.text.slice(-remaining) };
      truncated = true;
    }
    remaining -= chunk.text.length;
  }
  return { chunks: chunks.slice(first), truncated: previous.truncated || truncated || first > 0 };
}

type Notify = { onNotify: (message: string) => void };

function jobActivityStatus(job: SessionJob): ActivityStatus {
  switch (job.status) {
    case 'running':
    case 'stopping':
      return 'running';
    case 'completed':
      return 'done';
    case 'failed':
      return 'failed';
    case 'killed':
      return 'canceled';
  }
}

function JobOutput({ job, onNotify }: Notify & { job: SessionJob }) {
  const subscribe = useSessionTasks()?.subscribeLog;
  const [log, setLog] = useState<LogState>({ chunks: [], truncated: false });
  const container = useRef<HTMLPreElement>(null);
  const atEnd = useRef(true);
  useEffect(() => subscribe?.(job.id, frame => {
    if (frame.jobId !== job.id) return;
    setLog(prev => frame.type === 'outputError'
      ? { ...prev, error: true }
      : appendLog(prev, frame.chunks, frame.truncated));
  }), [job.id, subscribe]);
  useLayoutEffect(() => {
    if (atEnd.current && container.current) container.current.scrollTop = container.current.scrollHeight;
  }, [log]);
  const copy = async () => {
    const ok = await copyTextToClipboard(job.label);
    onNotify(i18nService.t(ok ? 'copied' : 'copyFailed'));
  };
  return (
    <div className="mb-1 overflow-hidden rounded-xl border border-border bg-surface-raised text-[11px] text-foreground">
      <div className="flex items-start gap-2 border-b border-border px-2.5 py-2">
        <span className="font-mono text-secondary">$</span>
        <code className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{job.label}</code>
        <button type="button" onClick={copy} className="shrink-0 text-xs text-secondary hover:text-foreground">{i18nService.t('copy')}</button>
      </div>
      <pre ref={container} tabIndex={0} onScroll={event => {
        const el = event.currentTarget;
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 16;
      }} className="max-h-[min(30vh,240px)] overflow-y-auto overscroll-contain whitespace-pre-wrap p-2.5 leading-[1.55] [overflow-wrap:anywhere]">
        {log.truncated && <span className="block text-secondary">{i18nService.t('coworkJobTail')}</span>}
        {log.chunks.map((chunk, index) => <span key={index} className={chunk.stderr ? 'text-amber-600 dark:text-amber-400' : ''}>{chunk.text}</span>)}
        {!log.chunks.length && !log.error && <span className="text-secondary">{job.progress || job.detail || i18nService.t('coworkJobEmpty')}</span>}
        {log.error && <span className="block text-secondary">{i18nService.t('coworkJobOutputError')}</span>}
      </pre>
    </div>
  );
}

function JobRow({ job, expanded, toggle, onNotify }: Notify & { job: SessionJob; expanded: boolean; toggle: () => void }) {
  const watch = useSessionTasks()?.watch;
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 3500);
    return () => window.clearTimeout(timer);
  }, [armed]);
  const [busy, setBusy] = useState(false);
  const live = job.status === 'running' || job.status === 'stopping';
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live]);
  const stop = async () => {
    if (busy || !watch) return;
    if (!armed) { setArmed(true); return; }
    setArmed(false);
    setBusy(true);
    try {
      if (!await watch.stopJob(job.id)) onNotify(i18nService.t('coworkJobStopError'));
    } catch {
      onNotify(i18nService.t('coworkJobStopError'));
    } finally {
      setBusy(false);
    }
  };
  const status = i18nService.t(({
    running: 'coworkStatusRunning', stopping: 'coworkJobStopping', completed: 'coworkStatusCompleted',
    failed: 'coworkStatusError', killed: 'coworkJobKilled',
  } as const)[job.status]);
  const elapsed = formatElapsedDuration((job.finishedAt ?? now) - job.startedAt);
  return (
    <div>
      <div className="flex items-center gap-1">
        <button type="button" className="session-panel-row flex-1"
          aria-expanded={expanded} onClick={toggle} title={[job.label, status, job.progress || job.detail].filter(Boolean).join('\n')}>
          <span className="session-panel-row-status">
            <ActivityStatusIcon status={jobActivityStatus(job)} />
          </span>
          <span className="min-w-0 flex-1 truncate text-foreground">{job.label}</span>
          <span className="shrink-0 text-xs text-secondary">{job.status === 'running' ? elapsed : status}</span>
          <ChevronDownIcon className={`h-3.5 w-3.5 shrink-0 text-secondary ${expanded ? 'rotate-180' : ''}`} />
        </button>
        {expanded && job.status === 'running' && (
          <button type="button" disabled={busy} aria-label={i18nService.t('stop') + ' ' + job.label} title={i18nService.t('stop')}
            onBlur={() => setArmed(false)} onClick={stop} className="rounded-md p-1.5 text-secondary hover:bg-surface-raised hover:text-foreground disabled:opacity-40">
            {armed ? <span className="text-xs text-danger">{i18nService.getLanguage?.() !== 'en' ? '确认停止' : 'Confirm stop'}</span>
              : <StopIcon className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>
      {expanded && <JobOutput job={job} onNotify={onNotify} />}
    </div>
  );
}

export function SessionJobs({ jobs, onNotify }: Notify & { jobs: SessionJob[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  return <>{jobs.map(job => <JobRow key={job.id} job={job} expanded={selected === job.id}
    toggle={() => setSelected(selected === job.id ? null : job.id)} onNotify={onNotify} />)}</>;
}
