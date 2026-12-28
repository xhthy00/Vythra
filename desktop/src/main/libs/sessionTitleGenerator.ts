import {
  type GenerateSessionTitleRequest,
  SESSION_TITLE_INPUT_MAX_CHARS,
  SESSION_TITLE_MAX_CHARS,
} from '../../common/sessionTitle';

interface SessionTitleDependencies {
  getAccountKey: () => string | null;
  requestTitle: (request: GenerateSessionTitleRequest, signal: AbortSignal) => Promise<string | null>;
  getSession: (sessionId: string) => { title: string } | null;
  setTitle: (sessionId: string, title: string) => void;
}

/** Best-effort title generation with guarded writes to the Cowork session. */
export class SessionTitleGenerator {
  private readonly pending = new Map<string, AbortController>();

  constructor(private readonly deps: SessionTitleDependencies) {}

  cancel(sessionId: string): void {
    this.pending.get(sessionId)?.abort();
    this.pending.delete(sessionId);
  }

  async generate(request: GenerateSessionTitleRequest): Promise<string | null> {
    const accountKey = this.deps.getAccountKey();
    if (!accountKey || !request || typeof request.sessionId !== 'string'
      || typeof request.text !== 'string' || !request.text.trim() || request.text.length > 2 * SESSION_TITLE_INPUT_MAX_CHARS
      || Array.from(request.text).length > SESSION_TITLE_INPUT_MAX_CHARS
      || this.pending.has(request.sessionId)
      || this.deps.getSession(request.sessionId)?.title !== request.expectedTitle) return null;

    const controller = new AbortController();
    this.pending.set(request.sessionId, controller);
    const timeout = setTimeout(() => controller.abort(), 5_000);
    try {
      const title = await this.deps.requestTitle(request, controller.signal);
      if (typeof title !== 'string' || !title.trim()
        || Array.from(title).length > SESSION_TITLE_MAX_CHARS
        || Array.from(title).some(character => {
          const code = character.codePointAt(0)!;
          return code < 32 || (code >= 127 && code <= 159) || code === 0x2028 || code === 0x2029;
        })
        || controller.signal.aborted
        || this.deps.getAccountKey() !== accountKey
        || this.deps.getSession(request.sessionId)?.title !== request.expectedTitle) return null;

      this.deps.setTitle(request.sessionId, title.trim());
      return title.trim();
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
      if (this.pending.get(request.sessionId) === controller) this.pending.delete(request.sessionId);
    }
  }
}
