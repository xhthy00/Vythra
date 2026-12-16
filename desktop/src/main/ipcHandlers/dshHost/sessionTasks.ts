import { stripVTControlCharacters } from 'node:util';
import type { IpcMain, WebContents } from 'electron';
import { DshHostIpc } from '../../../shared/dshEngine/hostConstants';
import {
  JOB_LOG_LIMIT, type SessionJob, type SessionTaskUpdate, type SessionTaskWatch, type SessionTodo,
} from '../../../shared/dshEngine/sessionTasks';
import type { DshTypertClient } from '../../libs/dsh/dshTypertClient';
import type { CoworkRuntime } from '../../libs/agentEngine/types';

interface TaskSource {
  nativeId: string;
  client: Pick<DshTypertClient, 'openStream' | 'getSessionProjections' | 'call'>;
  events: Pick<CoworkRuntime, 'on' | 'off'>;
  active: () => boolean;
}

type NativeJob = SessionJob & { owner?: string; output: { total: number }; exitCode?: number };
type OutputFrame =
  | { type: 'opened' | 'status'; job: NativeJob }
  | { type: 'output'; chunks: { text: string; channel?: string; gapBefore?: boolean }[]; lossy?: boolean };

function readTodos(raw: unknown): SessionTodo[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(item =>
    typeof item?.content === 'string' && ['pending', 'in_progress', 'completed'].includes(item.status)
      ? [{ content: item.content, status: item.status }] : []);
}

// The DSH list also includes unowned jobs. Never expose or control these through a chat.
export function watchTasks(source: TaskSource, notify: (update: SessionTaskUpdate) => void): SessionTaskWatch {
  const { nativeId: sessionId, client, events, active } = source;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let output: AbortController | undefined;
  let selected: string | null = null;
  let jobs: NativeJob[] = [];
  let liveTodos = false;
  const send = (update: SessionTaskUpdate) => {
    if (!signal.aborted && active()) notify(update);
  };
  const onTodos = (id: string, todos: unknown) => {
    if (id !== sessionId) return;
    liveTodos = true;
    send({ type: 'todos', todos: readTodos(todos) });
  };
  events.on('sessionTodos', onTodos);
  void client.getSessionProjections(sessionId, signal).then(snapshot => {
    const values = (snapshot?.values ?? snapshot) as Record<string, unknown> | null;
    if (!liveTodos && values && 'todos' in values) onTodos(sessionId, values.todos);
  }).catch(() => { /* Older hosts still publish plans as tool calls. */ });

  const list = async () => {
    const stream = client.openStream<{ type: 'rows'; jobs: NativeJob[] }>('job/list', { request: { sessionId } }, signal);
    for await (const frame of stream) {
      if (signal.aborted || !active()) return;
      if (frame.type !== 'rows') continue;
      jobs = frame.jobs.filter(job => job.owner === sessionId);
      if (selected && !jobs.some(job => job.id === selected)) output?.abort();
      notify({ type: 'jobs', jobs: jobs.map(({ id, label, startedAt, finishedAt, progress, status, detail, exitCode }) => ({
        id, label, startedAt, finishedAt, progress, detail,
        status: status === 'completed' && exitCode ? 'failed' : status,
      })) });
    }
  };
  void list().catch(() => send({ type: 'disconnected' }));

  const follow = async (job: NativeJob, followSignal: AbortSignal) => {
    const jobId = job.id;
    const from = Math.max(0, job.output.total - JOB_LOG_LIMIT);
    const stream = client.openStream<OutputFrame>('job/follow', { request: { sessionId, jobId, from } }, followSignal);
    let skipped = from > 0;
    for await (const frame of stream) {
      if (followSignal.aborted || !active()) return;
      if (frame.type !== 'output') continue;
      const chunks = frame.chunks.map(chunk => ({
        text: stripVTControlCharacters(chunk.text), stderr: chunk.channel === 'stderr',
      }));
      notify({ type: 'output', jobId, chunks, truncated: skipped || !!frame.lossy || frame.chunks.some(c => c.gapBefore) });
      skipped = false;
    }
  };

  return {
    selectJob(jobId) {
      output?.abort();
      selected = jobId;
      const job = jobs.find(row => row.id === jobId);
      if (!job || !active() || signal.aborted) return;
      output = new AbortController();
      const followSignal = output.signal;
      void follow(job, followSignal).catch(() => {
        if (!followSignal.aborted) send({ type: 'outputError', jobId: job.id });
      });
    },
    async stopJob(jobId) {
      if (signal.aborted || !active() || !jobs.some(row => row.id === jobId && row.status === 'running')) return false;
      try {
        const result = await client.call<{ outcome: string }>('job/kill', { request: { sessionId, jobId } }, signal);
        return result.outcome === 'requested' || result.outcome === 'already-finished';
      } catch {
        return false;
      }
    },
    dispose() {
      events.off('sessionTodos', onTodos);
      output?.abort();
      lifetime.abort();
    },
  };
}

export function registerSessionTasks(
  ipc: IpcMain,
  resolve: (sender: WebContents, sessionId: string) => TaskSource | null,
) {
  // One active conversation per window. A late cleanup cannot close the next conversation.
  const watches = new Map<WebContents, { key: string; watch: SessionTaskWatch; close: () => void }>();
  ipc.on(DshHostIpc.WatchSessionTasks, ({ sender }, key: string, sessionId: string) => {
    if (typeof key !== 'string' || typeof sessionId !== 'string') return;
    watches.get(sender)?.close();
    const notify = (update: SessionTaskUpdate) => {
      if (!sender.isDestroyed()) sender.send(DshHostIpc.SessionTaskUpdate, key, update);
    };
    const source = resolve(sender, sessionId);
    if (!source) return notify({ type: 'disconnected' });
    const watch = watchTasks(source, notify);
    const close = () => {
      watch.dispose();
      sender.off('destroyed', close);
      sender.off('did-navigate', close);
      watches.delete(sender);
    };
    watches.set(sender, { key, watch, close });
    sender.once('destroyed', close);
    sender.once('did-navigate', close);
  });
  ipc.on(DshHostIpc.UnwatchSessionTasks, ({ sender }, key) => {
    const current = watches.get(sender);
    if (current?.key === key) current?.close();
  });
  ipc.on(DshHostIpc.SelectSessionJob, ({ sender }, key, jobId) => {
    const current = watches.get(sender);
    if (current?.key === key) current?.watch.selectJob(jobId);
  });
  ipc.handle(DshHostIpc.StopSessionJob, ({ sender }, key, jobId) => {
    const current = watches.get(sender);
    return current && current.key === key ? current.watch.stopJob(jobId) : false;
  });
}
