import { CheckIcon, ChevronDownIcon, ListBulletIcon } from '@heroicons/react/24/outline';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { SessionJob, SessionTaskWatch, SessionTodo, SessionTaskUpdate } from '../../../shared/dshEngine/sessionTasks';
import type { CoworkMessage } from '../../types/cowork';
import { i18nService } from '../../services/i18n';
import { isPlanToolName, isTodoWriteToolName, parseActivityPlan, parseTodoWriteItems } from './messageDisplayUtils';

type LogUpdate = Extract<SessionTaskUpdate, { type: 'output' | 'outputError' }>;
interface TaskState {
  sessionId: string;
  watch: SessionTaskWatch;
  jobs: SessionJob[];
  todos?: SessionTodo[];
  subscribeLog: (id: string, listener: (update: LogUpdate) => void) => () => void;
}
const Tasks = createContext<TaskState | null>(null);
export const useSessionTasks = () => useContext(Tasks);

export function SessionTasksProvider({ sessionId, nativeId, children }: {
  sessionId?: string; nativeId?: string | null; children: ReactNode;
}) {
  const [state, setState] = useState<TaskState | null>(null);
  useEffect(() => {
    const host = window.electron?.dshHost;
    if (!sessionId || !host?.watchSessionTasks) return;
    let watch: SessionTaskWatch | undefined;
    let retry: number | undefined;
    let attempts = 0;
    let disposed = false;
    const connect = () => {
      window.clearTimeout(retry);
      watch?.dispose();
      if (disposed) return;
      let log: ((update: LogUpdate) => void) | undefined;
      const current = host.watchSessionTasks(sessionId, update => {
        if (disposed || watch !== current) return;
        if (update.type === 'disconnected') {
          setState(null);
          // New sessions can reach the renderer before the host binds their native ID.
          if (attempts < 6) retry = window.setTimeout(connect, Math.min(4000, 250 * 2 ** attempts++));
        } else if (update.type === 'jobs') {
          attempts = 0;
          setState(prev => prev?.watch === current ? { ...prev, jobs: update.jobs } : prev);
        } else if (update.type === 'todos') {
          setState(prev => prev?.watch === current ? { ...prev, todos: update.todos } : prev);
        } else {
          log?.(update);
        }
      });
      watch = current;
      setState({
        sessionId, watch: current, jobs: [],
        subscribeLog(id, listener) {
          log = listener;
          current.selectJob(id);
          return () => {
            if (log === listener) {
              log = undefined;
              current.selectJob(null);
            }
          };
        },
      });
    };
    connect();
    const unsubscribe = host.onConnectionChanged(connect);
    return () => {
      disposed = true;
      window.clearTimeout(retry);
      unsubscribe();
      watch?.dispose();
    };
  }, [sessionId, nativeId]);
  return <Tasks.Provider value={state?.sessionId === sessionId ? state : null}>{children}</Tasks.Provider>;
}

// Older engines publish whole plans through tool calls. A new prompt or empty plan clears them.
export function latestTaskSteps(messages: CoworkMessage[], todos?: SessionTodo[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.type === 'user') break;
    if (message.type !== 'tool_use') continue;
    const name = message.metadata?.toolName ?? message.content;
    if (!isPlanToolName(name)) continue;
    if (todos !== undefined && isTodoWriteToolName(name)) break;
    return parseActivityPlan(name, message.metadata?.toolInput)?.steps ?? [];
  }
  return parseTodoWriteItems({ todos }) ?? [];
}

export function TaskSpinner() {
  return <span aria-hidden="true" className="inline-block h-3 w-3 shrink-0 rounded-full border-[1.5px] border-secondary/30 border-t-secondary motion-safe:animate-spin" />;
}

export function SessionTaskDock({ messages }: { messages: CoworkMessage[] }) {
  const todos = useSessionTasks()?.todos;
  const items = useMemo(() => latestTaskSteps(messages, todos), [messages, todos]);
  const [collapsed, setCollapsed] = useState(false);
  if (!items.length) return null;
  const title = i18nService.t('coworkTaskDock');
  const labels = {
    completed: i18nService.t('coworkTodoCompleted'),
    in_progress: i18nService.t('coworkTodoInProgress'),
    pending: i18nService.t('coworkTodoPending'),
    unknown: i18nService.t('coworkTodoUnknownStatus'),
  };
  const summary = (Object.keys(labels) as Array<keyof typeof labels>).flatMap(status => {
    const count = items.filter(item => item.status === status).length;
    return count ? [count + ' ' + labels[status]] : [];
  }).join(' · ');
  return (
    <section aria-label={title} className="mx-3 mb-1.5 rounded-xl border border-border bg-background text-[13px] text-secondary shadow-sm">
      <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}
        className="flex min-h-9 w-full items-center gap-2 rounded-xl px-3 text-left hover:bg-surface-raised">
        <ListBulletIcon className="h-4 w-4 shrink-0" />
        <span className="shrink-0 font-medium text-foreground">{title}</span>
        <span aria-live="polite" className="min-w-0 truncate" title={summary}>{summary}</span>
        <ChevronDownIcon className={`ml-auto h-3.5 w-3.5 shrink-0 ${collapsed ? 'rotate-180' : ''}`} />
      </button>
      {!collapsed && (
        <ul className="max-h-[min(22vh,168px)] overflow-y-auto overscroll-contain px-3 pb-1">
          {items.map((item, index) => (
            <li key={index} className="flex items-start gap-2 py-1 leading-5">
              <span className="flex h-5 w-4 shrink-0 items-center justify-center" role="img" aria-label={labels[item.status]}>
                {item.status === 'completed' ? <CheckIcon className="h-3.5 w-3.5" /> : item.status === 'in_progress'
                  ? <TaskSpinner /> : <span className="h-1.5 w-1.5 rounded-full bg-secondary/40" />}
              </span>
              <span className={`min-w-0 [overflow-wrap:anywhere] ${item.status === 'completed' ? 'line-through opacity-70' : ''}`}>
                {item.primaryText}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
