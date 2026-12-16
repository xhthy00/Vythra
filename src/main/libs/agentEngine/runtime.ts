import type { Command, Session } from '../../../shared/cowork'

/** Application boundary. Native DSH frames must stay behind this interface. */
export interface Runtime {
  execute(command: Command): void | Promise<void>
  snapshot(): Session[]
  subscribe(listener: (session: Session) => void): () => void
  dispose(): void
}
