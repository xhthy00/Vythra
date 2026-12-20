import type { WebContents } from 'electron';
import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  CompanionAnalyticsOutcome as Outcome,
  CompanionAnalyticsStage as Stage,
} from '../../shared/desktopCompanion/analytics';
import { CompanionQuickAnswerEventType, DesktopCompanionIpc } from '../../shared/desktopCompanion/constants';
import { CompanionSelectionAction } from '../../shared/desktopCompanion/selectionActions';
import { CompanionQuickAnswerService } from './quickAnswerService';

vi.mock('../i18n', () => ({ t: (key: string) => key, getLanguage: () => 'zh' }));

const sender = () => ({ id: 31, isDestroyed: () => false, send: vi.fn() });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('local-agent selection answers', () => {
  test('runs without any account session and streams the local agent answer', async () => {
    const reportAnalytics = vi.fn();
    const runAgent = vi.fn(async (input: {
      systemPrompt: string; prompt: string; onDelta: (text: string) => void;
    }) => {
      expect(input.systemPrompt).toContain('总结');
      expect(input.prompt).toContain('<selected_text>\nHello, world.\n</selected_text>');
      input.onDelta('你好');
      input.onDelta('，世界。');
    });
    const service = new CompanionQuickAnswerService({ runAgent, reportAnalytics });
    const owner = sender();
    try {
      expect(service.start(owner as unknown as WebContents, {
        requestId: 'summary', action: CompanionSelectionAction.Summarize, text: 'Hello, world.',
      })).toEqual({ success: true });
      await vi.waitFor(() => expect(owner.send).toHaveBeenCalledWith(
        DesktopCompanionIpc.QuickAnswerEvent,
        { requestId: 'summary', type: CompanionQuickAnswerEventType.Done },
      ));
      expect(owner.send).toHaveBeenCalledWith(
        DesktopCompanionIpc.QuickAnswerEvent,
        { requestId: 'summary', type: CompanionQuickAnswerEventType.Delta, text: '你好' },
      );
      expect(runAgent).toHaveBeenCalledTimes(1);
      expect(runAgent.mock.calls[0][0].requestId).toBe('summary');
      expect(reportAnalytics.mock.calls.map(([event]) => event.stage)).toEqual([Stage.Submit, Stage.Result]);
      expect(reportAnalytics.mock.lastCall?.[0]).toMatchObject({ outcome: Outcome.Success });
    } finally {
      service.dispose();
    }
  });

  test('sends the selected text, previous turns and follow-up instruction to the agent', async () => {
    const runAgent = vi.fn(async () => undefined);
    const service = new CompanionQuickAnswerService({ runAgent });
    const owner = sender();
    const history = [
      { role: 'assistant' as const, content: '上一轮回答' },
      { role: 'user' as const, content: '再详细一点' },
    ];
    try {
      service.start(owner as unknown as WebContents, {
        requestId: 'follow-up', action: CompanionSelectionAction.Ask, text: 'Hello, world.', history,
      });
      await vi.waitFor(() => expect(owner.send).toHaveBeenCalledWith(
        DesktopCompanionIpc.QuickAnswerEvent,
        { requestId: 'follow-up', type: CompanionQuickAnswerEventType.Done },
      ));
      const input = runAgent.mock.calls[0][0] as { systemPrompt: string; prompt: string };
      expect(input.systemPrompt).toContain('追问');
      expect(input.prompt).toContain('[assistant]\n上一轮回答');
      expect(input.prompt).toContain('[user]\n再详细一点');
    } finally {
      service.dispose();
    }
  });

  test('reports an agent failure as an error event', async () => {
    const runAgent = vi.fn(async () => { throw new Error('local runtime failed'); });
    const service = new CompanionQuickAnswerService({ runAgent });
    const owner = sender();
    try {
      service.start(owner as unknown as WebContents, {
        requestId: 'failed', action: CompanionSelectionAction.Summarize, text: 'Text',
      });
      await vi.waitFor(() => expect(owner.send).toHaveBeenCalledWith(
        DesktopCompanionIpc.QuickAnswerEvent,
        expect.objectContaining({ requestId: 'failed', type: CompanionQuickAnswerEventType.Error }),
      ));
    } finally {
      service.dispose();
    }
  });

  test('aborts the local agent signal without reporting an answer or an error', async () => {
    let signal: AbortSignal | undefined;
    const runAgent = vi.fn((input: { signal: AbortSignal }) => new Promise<void>((_resolve, reject) => {
      signal = input.signal;
      input.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }));
    const service = new CompanionQuickAnswerService({ runAgent });
    const owner = sender();
    try {
      service.start(owner as unknown as WebContents, {
        requestId: 'cancelled', action: CompanionSelectionAction.Summarize, text: 'Text',
      });
      await vi.waitFor(() => expect(signal).toBeDefined());
      service.abort('cancelled');
      expect(signal?.aborted).toBe(true);
      await Promise.resolve();
      expect(owner.send).not.toHaveBeenCalled();
    } finally {
      service.dispose();
    }
  });

  test('keeps translation on the language tools service', () => {
    const runAgent = vi.fn(async () => undefined);
    const service = new CompanionQuickAnswerService({ runAgent });
    const owner = sender();
    try {
      expect(service.start(owner as unknown as WebContents, {
        requestId: 'translate', action: CompanionSelectionAction.Translate, text: 'Hello',
      })).toEqual({ success: false, error: 'desktopCompanionRequestFailed' });
      expect(runAgent).not.toHaveBeenCalled();
    } finally {
      service.dispose();
    }
  });
});
