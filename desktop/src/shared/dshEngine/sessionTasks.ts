export interface SessionTodo {
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface SessionJob {
  id: string;
  label: string;
  status: 'running' | 'stopping' | 'completed' | 'failed' | 'killed';
  startedAt: number;
  finishedAt?: number;
  detail?: string;
  progress?: string;
}

export interface JobChunk {
  text: string;
  stderr: boolean;
}

export type SessionTaskUpdate =
  | { type: 'todos'; todos: SessionTodo[] }
  | { type: 'jobs'; jobs: SessionJob[] }
  | { type: 'output'; jobId: string; chunks: JobChunk[]; truncated: boolean }
  | { type: 'outputError'; jobId: string }
  | { type: 'disconnected' };

export interface SessionTaskWatch {
  selectJob: (jobId: string | null) => void;
  stopJob: (jobId: string) => Promise<boolean>;
  dispose: () => void;
}

export type WatchSessionTasks = (sessionId: string, listener: (update: SessionTaskUpdate) => void) => SessionTaskWatch;

export const JOB_LOG_LIMIT = 24000;
