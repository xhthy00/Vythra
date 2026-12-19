import { stripVTControlCharacters } from 'node:util';

import type { IpcMain, WebContents } from 'electron';

import { DshHostIpc } from '../../../shared/dshEngine/hostConstants';
import {
  JOB_LOG_LIMIT, type SessionJob, type SessionTaskUpdate, type SessionTaskWatch, type SessionTodo,
} from '../../../shared/dshEngine/sessionTasks';
import type { CoworkRuntime } from '../../libs/agentEngine/types';
import type { DshTypertClient } from '../../libs/dsh/dshTypertClient';
import { inspectPanelGit, panelTeam } from './sessionEnvironment';

interface TaskSource {
  nativeId: string;
  cwd?: string;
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
export function watchTasks(source: TaskSource, notify: (update: SessionTaskUpdate) => void, initiallyVisible = true): SessionTaskWatch {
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
  let visible = initiallyVisible;
  let poll: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let directory: string | undefined;
  let environment: Extract<SessionTaskUpdate, { type: 'environment' }> = {
    type: 'environment', cwd: source.cwd, team: [],
  };
  let last = '';
  const publish = () => {
    const serialized = JSON.stringify(environment);
    if (serialized !== last && (environment.cwd || environment.team.length || environment.host || last)) {
      last = serialized;
      send(environment);
    }
  };
  const cancelPoll = () => {
    clearTimeout(timer);
    poll?.abort();
  };
  const refresh = async () => {
    cancelPoll();
    if (signal.aborted || !active()) return;
    poll = new AbortController();
    const request = poll.signal;
    try {
      const snapshot = await client.getSessionProjections(sessionId, request).catch((): null => null);
      if (request.aborted || !active()) return;
      const raw = snapshot && typeof snapshot === 'object' && 'values' in snapshot ? snapshot.values : snapshot;
      // Missing projections are not a workspace reset. Keep the last session-local values.
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        const values = raw as Record<string, unknown>;
        if (!liveTodos && 'todos' in values) onTodos(sessionId, values.todos);
        const current = values.workingDirectory;
        if (current === null || current === directory) directory = undefined;
        const cwd = directory ?? (typeof current === 'string' ? current || source.cwd
          : current === null ? source.cwd : environment.cwd);
        const host = values.workingDirectoryHost as { id?: unknown } | null;
        environment = {
          ...environment, cwd,
          git: cwd === environment.cwd ? environment.git : undefined,
          host: 'workingDirectoryHost' in values ? (typeof host?.id === 'string' ? host.id : undefined) : environment.host,
          team: 'agentTeam' in values ? panelTeam(values.agentTeam) : environment.team,
        };
      }
      publish();
      if (visible && environment.cwd && environment.cwd === source.cwd) {
        const git = await inspectPanelGit(environment.cwd, request);
        if (request.aborted || !active()) return;
        environment = { ...environment, git };
        publish();
      }
    } finally {
      if (visible && !request.aborted && active()) timer = setTimeout(refresh, 15000);
    }
  };
  const onDirectory = (id: string, cwd: string) => {
    if (id !== sessionId || !active()) return;
    directory = cwd;
    environment = { ...environment, cwd, git: undefined };
    publish();
    if (visible) void refresh();
  };
  events.on('sessionDirectory', onDirectory);
  void refresh();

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
    setPanelVisible(next) {
      if (signal.aborted || visible === next) return;
      visible = next;
      if (visible) void refresh();
      else cancelPoll();
    },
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
      cancelPoll();
      events.off('sessionDirectory', onDirectory);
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
    const watch = watchTasks(source, notify, false);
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
  ipc.on(DshHostIpc.SetSessionPanelVisible, ({ sender }, key, visible) => {
    const current = watches.get(sender);
    if (current && current.key === key && typeof visible === 'boolean') current.watch.setPanelVisible(visible);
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
