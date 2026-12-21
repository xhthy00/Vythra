import { describe, expect, test } from 'vitest';

import type { CuaApprovalRequest } from '../../../shared/computerUse/native';
import type { DshWaterfallOutcome } from '../dsh/dshTypertClient';
import { DshRuntimeAdapter } from './dshRuntimeAdapter';

function adapterWithCuaPending() {
  const adapter = new DshRuntimeAdapter({
    hostManager: { start: async () => {}, isReady: () => true, getClient: () => null, bindSessionContext: async () => ({ ok: true }), deleteSessionFiles: async () => ({ ok: true }) } as never,
    store: {} as never,
  });
  const outcomes: DshWaterfallOutcome[] = [];
  const cuaApproval: CuaApprovalRequest = {
    questionId: 'cua-app-access',
    question: 'Allow computer use to control Notepad?',
    detail: 'The agent can read and operate this app.',
    subjectName: 'Notepad',
    allowRemember: true,
    labels: {
      allow: 'Allow for this session',
      deny: 'Deny',
      allowAlways: 'Always allow',
      denyAlways: 'Always deny',
    },
  };
  const pending = new Map<string, unknown>([['req-1', {
    localOnly: true,
    requestId: 'req-1',
    coworkSessionId: 'cw-1',
    dshSessionId: 'dsh-1',
    kind: 'user-questions',
    request: { requestId: 'req-1', toolName: 'AskUserQuestion', toolInput: {}, cuaApproval },
    resolve: (outcome: DshWaterfallOutcome) => outcomes.push(outcome),
  }]]);
  (adapter as unknown as { pendingInteractions: Map<string, unknown> }).pendingInteractions = pending;
  return { adapter, outcomes };
}

describe('DSH CUA local approval result mapping', () => {
  test('maps allow/remember to the exact DSH answer with the original raw question id', async () => {
    const { adapter, outcomes } = adapterWithCuaPending();
    await adapter.respondToPermission('req-1', {
      behavior: 'allow',
      updatedInput: { cuaApprovalAction: 'allow', cuaApprovalRemember: true },
    });
    expect(outcomes).toEqual([{
      kind: 'result',
      value: { answers: [{ id: 'cua-app-access', selected: ['Always allow'] }] },
    }]);
  });

  test('maps deny to the canonical deny label and rejects an invented decision', async () => {
    const deny = adapterWithCuaPending();
    await deny.adapter.respondToPermission('req-1', {
      behavior: 'allow',
      updatedInput: { cuaApprovalAction: 'deny' },
    });
    expect(deny.outcomes[0]).toEqual({
      kind: 'result',
      value: { answers: [{ id: 'cua-app-access', selected: ['Deny'] }] },
    });

    const invalid = adapterWithCuaPending();
    await invalid.adapter.respondToPermission('req-1', {
      behavior: 'allow',
      updatedInput: { cuaApprovalAction: 'always-yes' },
    });
    expect(invalid.outcomes[0]).toMatchObject({
      kind: 'rejected',
      error: { name: 'UserQuestionError', code: 'BAD_ANSWER' },
    });
  });

  test('a cancelled local CUA prompt uses DSH ASK_CANCELLED so it becomes a denial', async () => {
    const { adapter, outcomes } = adapterWithCuaPending();
    await adapter.respondToPermission('req-1', { behavior: 'deny', message: 'Cancelled by user' });
    expect(outcomes[0]).toMatchObject({
      kind: 'rejected',
      error: { name: 'UserQuestionError', code: 'ASK_CANCELLED' },
    });
  });
});
