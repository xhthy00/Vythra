import { describe, expect, test } from 'vitest';

import {
  CuaApprovalDecision,
  isComputerUseSystemReady,
  parseDshCuaApprovalRequest,
  resolveDshCuaApprovalLabel,
} from '../src/shared/computerUse/native';

function approvalRequest(overrides: {
  intent?: Record<string, unknown>;
  options?: Array<{ label: string }>;
  question?: Record<string, unknown>;
} = {}): Record<string, unknown> {
  return {
    questions: [{
      id: 'cua-app-access',
      question: 'Allow computer use to control Notepad?',
      detail: 'The agent can read and operate this app. Manage it later in settings.',
      options: overrides.options ?? [
        { label: 'Allow for this session' },
        { label: 'Deny' },
        { label: 'Always allow' },
        { label: 'Always deny' },
      ],
      ...overrides.question,
      intent: overrides.intent ?? {
        kind: 'approval',
        approve: 'Allow for this session',
        reject: 'Deny',
        remember: { approve: 'Always allow', reject: 'Always deny' },
        subject: { name: 'Notepad' },
        display: {
          question: { en: 'Allow control?', zh: '允许控制吗？' },
          detail: { en: 'Read and operate this app.', zh: '读取并操作此应用。' },
          approve: { en: 'Allow this session', zh: '本会话允许' },
        },
      },
    }],
  };
}

describe('DSH CUA approval protocol helpers', () => {
  test('projects a valid approval intent without trusting option order', () => {
    const parsed = parseDshCuaApprovalRequest(approvalRequest());
    expect(parsed).toMatchObject({
      questionId: 'cua-app-access',
      question: 'Allow computer use to control Notepad?',
      detail: 'The agent can read and operate this app. Manage it later in settings.',
      subjectName: 'Notepad',
      allowRemember: true,
      labels: {
        allow: 'Allow for this session',
        deny: 'Deny',
        allowAlways: 'Always allow',
        denyAlways: 'Always deny',
      },
    });
    expect(parsed?.display?.question.zh).toBe('允许控制吗？');
  });

  test('maps semantic choices to the exact canonical labels and falls back safely', () => {
    const parsed = parseDshCuaApprovalRequest(approvalRequest())!;
    expect(resolveDshCuaApprovalLabel(parsed, CuaApprovalDecision.Allow, false)).toBe('Allow for this session');
    expect(resolveDshCuaApprovalLabel(parsed, CuaApprovalDecision.Allow, true)).toBe('Always allow');
    expect(resolveDshCuaApprovalLabel(parsed, CuaApprovalDecision.Deny, true)).toBe('Always deny');

    const noRemember = parseDshCuaApprovalRequest(approvalRequest({
      intent: { kind: 'approval', approve: 'Allow', reject: 'Deny', display: { question: { en: 'Allow?' } } },
      options: [{ label: 'Allow' }, { label: 'Deny' }],
    }))!;
    expect(resolveDshCuaApprovalLabel(noRemember, CuaApprovalDecision.Allow, true)).toBe('Allow');
    expect(resolveDshCuaApprovalLabel(noRemember, CuaApprovalDecision.Deny, true)).toBe('Deny');
  });

  test('rejects generic questions, review intents, secret inputs, timed questions and malformed option sets', () => {
    const generic = approvalRequest();
    delete (generic.questions as Array<Record<string, unknown>>)[0].intent;
    expect(parseDshCuaApprovalRequest(generic)).toBeNull();

    expect(parseDshCuaApprovalRequest(approvalRequest({
      intent: { kind: 'plan-review', approve: 'Approve' },
    }))).toBeNull();
    expect(parseDshCuaApprovalRequest(approvalRequest({
      question: { isSecret: true },
    }))).toBeNull();
    expect(parseDshCuaApprovalRequest(approvalRequest({
      question: { multiSelect: true },
    }))).toBeNull();
    expect(parseDshCuaApprovalRequest(approvalRequest({
      options: [{ label: 'Allow for this session' }, { label: 'Deny' }],
    }))).toBeNull();
    const timed = approvalRequest();
    (timed as Record<string, unknown>).wait = { callId: 'call-1' };
    expect(parseDshCuaApprovalRequest(timed)).toBeNull();
  });

  test('requires both macOS permissions and keeps the Windows readiness rules', () => {
    expect(isComputerUseSystemReady({ platform: 'darwin', accessibility: true, screenRecording: false })).toBe(false);
    expect(isComputerUseSystemReady({ platform: 'darwin', accessibility: true, screenRecording: true })).toBe(true);
    expect(isComputerUseSystemReady({ platform: 'windows', sessionLocked: false, captureAvailable: true, elevated: false })).toBe(true);
    expect(isComputerUseSystemReady({ platform: 'windows', sessionLocked: false, captureAvailable: false, elevated: false })).toBe(false);
    expect(isComputerUseSystemReady({ platform: 'windows', sessionLocked: true, captureAvailable: true, elevated: false })).toBe(false);
  });
});
