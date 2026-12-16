export interface Model {
  id: string
  name: string
  baseURL: string
  model: string
  hasKey: boolean
}
export type Draft = Omit<Model, 'hasKey'> & { key?: string }
export type Preferences = { models: Model[]; active: string; installed: boolean; demo?: boolean }
export type ModelAction =
  | { type: 'list' }
  | { type: 'save' | 'test'; value: Draft }
  | { type: 'remove' | 'activate'; id: string }
export const channels = {
  extensions: 'extensions:manage',
  models: 'models:manage',
  command: 'cowork:command',
  snapshot: 'cowork:snapshot',
  update: 'cowork:update',
  workspace: 'workspace:pick',
} as const

export type Phase = 'running' | 'approval' | 'completed' | 'cancelled' | 'failed' | 'reconnecting'
export type FileStep = {
  id: string
  callId: string
  operation: 'read' | 'write' | 'mcp'
  path: string
  state: 'pending' | 'done' | 'denied' | 'failed' | 'expired' | 'committing' | 'interrupted'
  at: number
  expires?: number
  before?: string
  content?: string
  note: string
}
export type Turn = {
  write?: boolean
  steps?: FileStep[]
  id: string
  prompt: string
  text: string
  phase: Phase
  preview?: string
}
export interface Session {
  title?: string
  pinned?: boolean
  trashed?: boolean
  updated?: number
  agentId?: string
  providerId?: string
  model?: string
  id: string
  version: number
  workspace: string
  turns: Turn[]
}
export type Command =
  | { type: 'organize'; sessionId: string; action: 'pin' | 'unpin' | 'trash' | 'restore' | 'export' }
  | { type: 'rename'; sessionId: string; title: string }
  | {
      type: 'send'
      skillId?: string
      providerId?: string
      agentId?: string
      sessionId: string
      prompt: string
      workspace: string
      write?: boolean
      submissionId?: string
    }
  | { type: 'stop'; sessionId: string; turnId: string }
  | { type: 'decide'; sessionId: string; turnId: string; allow: boolean; decisionId?: string }
  | { type: 'reveal'; sessionId: string; turnId: string; stepId: string }

export interface Connection {
  extensions?(
    request: import('../extensions').ExtensionRequest,
  ): Promise<import('../extensions').Panel | null>
  models?(action: ModelAction): Promise<Preferences>
  command(command: Command): Promise<void>
  snapshot(): Promise<Session[]>
  subscribe(listener: (session: Session) => void): () => void
  pickWorkspace(): Promise<string | null>
}
export const isActive = (phase?: Phase) =>
  phase === 'running' || phase === 'approval' || phase === 'reconnecting'
