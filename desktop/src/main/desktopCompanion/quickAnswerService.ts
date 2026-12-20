import type { WebContents } from 'electron';

import {
  CompanionAnalyticsOutcome as Outcome,
  CompanionAnalyticsReason as Reason,
  CompanionAnalyticsSource,
} from '../../shared/desktopCompanion/analytics';
import {
  type CompanionQuickAnswerEvent,
  CompanionQuickAnswerEventType,
  type CompanionQuickAnswerRequest,
  type CompanionQuickAnswerResult,
  DesktopCompanionIpc,
} from '../../shared/desktopCompanion/constants';
import {
  buildCompanionQuickAnswerPrompt,
  COMPANION_SELECTION_MAX_CHARS,
  CompanionSelectionAction,
  isCompanionSelectionAction,
} from '../../shared/desktopCompanion/selectionActions';
import { getLanguage, t } from '../i18n';
import { CompanionAnalytics, type CompanionAnalyticsReporter } from './companionAnalytics';

const REQUEST_TIMEOUT_MS = 90_000;
const MAX_HISTORY_TURNS = 12;

export interface CompanionAgentAnswerInput {
  requestId: string;
  systemPrompt: string;
  prompt: string;
  onDelta: (text: string) => void;
  signal: AbortSignal;
}

export type CompanionAgentAnswerRunner = (input: CompanionAgentAnswerInput) => Promise<unknown>;

interface QuickAnswerDeps {
  reportAnalytics?: CompanionAnalyticsReporter;
  runAgent?: CompanionAgentAnswerRunner;
}

interface Running {
  controller: AbortController;
  ownerId: number;
  finish: ReturnType<CompanionAnalytics['tool']>;
}

function serializeAnswerPrompt(prompt: ReturnType<typeof buildCompanionQuickAnswerPrompt>): string {
  return prompt.messages
    .map(message => `[${message.role}]\n${message.content}`)
    .join('\n\n');
}

/**
 * Streams short, sessionless-looking answers for the selection toolbar.
 * Each answer runs as a disposable local DSH agent session owned by the main
 * process; it never creates a cowork task and needs no Vythra account.
 */
export class CompanionQuickAnswerService {
  private running = new Map<string, Running>();
  private readonly analytics: CompanionAnalytics;

  constructor(private readonly deps: QuickAnswerDeps = {}) {
    this.analytics = new CompanionAnalytics(deps.reportAnalytics);
  }

  start(sender: WebContents, request: CompanionQuickAnswerRequest, source: CompanionAnalyticsSource = CompanionAnalyticsSource.Selection): CompanionQuickAnswerResult {
    const finish = isCompanionSelectionAction(request?.action) ? this.analytics.tool({
      source, tool: request.action, isFollowUp: (typeof request.question === 'string' && !!request.question.trim())
        || (Array.isArray(request.history) && request.history.length > 0),
    }) : undefined;
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 100) : '';
    const text = typeof request?.text === 'string' ? request.text.trim() : '';
    if (!requestId || !text || !isCompanionSelectionAction(request.action) || request.action === CompanionSelectionAction.Translate) {
      finish?.(Outcome.Blocked, Reason.InvalidInput);
      return { success: false, error: t('desktopCompanionRequestFailed') };
    }
    if (!this.deps.runAgent) {
      finish?.(Outcome.Blocked, Reason.NoModel);
      return { success: false, error: t('desktopCompanionAnswerNoModel') };
    }
    const history = Array.isArray(request.history)
      ? request.history.filter(turn => turn && typeof turn.content === 'string').slice(-MAX_HISTORY_TURNS)
      : [];
    const prompt = buildCompanionQuickAnswerPrompt({
      action: request.action,
      text: text.slice(0, COMPANION_SELECTION_MAX_CHARS),
      question: typeof request.question === 'string' ? request.question.slice(0, 4_000) : undefined,
      history,
      language: getLanguage(),
    });
    this.abort(requestId);
    const controller = new AbortController();
    this.running.set(requestId, { controller, ownerId: sender.id, finish: finish! });
    void this.stream(sender, requestId, prompt, controller);
    return { success: true };
  }

  abort(requestId: string): void {
    this.running.get(requestId)?.finish(Outcome.Cancelled);
    this.running.get(requestId)?.controller.abort();
    this.running.delete(requestId);
  }

  abortOwnedBy(ownerId: number): void {
    for (const [requestId, running] of this.running) {
      if (running.ownerId === ownerId) this.abort(requestId);
    }
  }

  dispose(): void {
    for (const requestId of [...this.running.keys()]) this.abort(requestId);
  }

  private async stream(
    sender: WebContents,
    requestId: string,
    prompt: ReturnType<typeof buildCompanionQuickAnswerPrompt>,
    controller: AbortController,
  ): Promise<void> {
    const finish = this.running.get(requestId)!.finish;
    const isCurrent = () => this.running.get(requestId)?.controller === controller && !sender.isDestroyed();
    const send = (event: CompanionQuickAnswerEvent) => {
      if (!isCurrent()) { finish(Outcome.Cancelled); return; }
      if (event.type === CompanionQuickAnswerEventType.Done) finish(Outcome.Success);
      if (event.type === CompanionQuickAnswerEventType.Error) finish(Outcome.Failed, Reason.Upstream);
      if (!sender.isDestroyed()) sender.send(DesktopCompanionIpc.QuickAnswerEvent, event);
    };
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    try {
      await this.deps.runAgent!({
        requestId,
        systemPrompt: prompt.system,
        prompt: serializeAnswerPrompt(prompt),
        onDelta: text => {
          if (text && isCurrent()) {
            send({ requestId, type: CompanionQuickAnswerEventType.Delta, text });
          }
        },
        signal: controller.signal,
      });
      if (!isCurrent() || controller.signal.aborted) return;
      send({ requestId, type: CompanionQuickAnswerEventType.Done });
    } catch (error) {
      if (!isCurrent()) return;
      if (controller.signal.aborted && !timedOut) return;
      const message = timedOut
        ? 'timeout'
        : error instanceof Error ? error.message : String(error);
      console.warn('[DesktopCompanion] Local agent answer failed:', message);
      send({
        requestId,
        type: CompanionQuickAnswerEventType.Error,
        message: /select an available model|no model|model.*unavailable/i.test(message)
          ? t('desktopCompanionAnswerNoModel')
          : t('desktopCompanionAnswerFailed', { error: message }),
      });
    } finally {
      clearTimeout(timeout);
      if (this.running.get(requestId)?.controller === controller) {
        this.running.delete(requestId);
      }
    }
  }
}
