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

export interface PanelTeamTask {
  id: string;
  subject: string;
  owner?: string;
  description?: string;
  status: 'pending' | 'in_progress' | 'completed' | 'blocked' | 'attention';
}
export interface PanelGit {
  branch: string;
  worktree: boolean;
  files: number;
  additions: number;
  deletions: number;
  statsIncomplete?: boolean;
}
export type SessionTaskUpdate =
  | { type: 'environment'; cwd?: string; host?: string; team: PanelTeamTask[]; git?: PanelGit }
  | { type: 'todos'; todos: SessionTodo[] }
  | { type: 'jobs'; jobs: SessionJob[] }
  | { type: 'output'; jobId: string; chunks: JobChunk[]; truncated: boolean }
  | { type: 'outputError'; jobId: string }
  | { type: 'disconnected' };

export interface SessionTaskWatch {
  setPanelVisible: (visible: boolean) => void;
  selectJob: (jobId: string | null) => void;
  stopJob: (jobId: string) => Promise<boolean>;
  dispose: () => void;
}

export type WatchSessionTasks = (sessionId: string, listener: (update: SessionTaskUpdate) => void) => SessionTaskWatch;

export const JOB_LOG_LIMIT = 24000;
