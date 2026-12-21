import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';

import type { CuaApprovalRequest } from '../../../../shared/computerUse/native';
import type { CoworkPermissionRequest } from '../../../types/cowork';
import CuaApprovalDock from './CuaApprovalDock';

vi.mock('../../../services/cowork', () => ({ coworkService: { respondToPermission: vi.fn() } }));
vi.mock('../../../services/i18n', () => ({
  i18nService: {
    t: (key: string) => key,
    getLanguage: () => 'zh',
  },
}));

const approval: CuaApprovalRequest = {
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
  display: {
    question: { zh: '允许智能体自动操作此应用吗？', en: 'Allow this app?' },
    detail: { zh: '允许后，智能体可以读取并操作此应用。', en: 'Read and operate it.' },
    approve: { zh: '本会话允许', en: 'Allow for this session' },
  },
};

const permission: CoworkPermissionRequest = {
  sessionId: 's',
  requestId: 'req-1',
  toolName: 'AskUserQuestion',
  toolInput: {},
  cuaApproval: approval,
};

describe('CuaApprovalDock', () => {
  test('renders the localized structured approval without generic free text or skip controls', () => {
    const html = renderToStaticMarkup(createElement(CuaApprovalDock, {
      sessionId: 's',
      permissions: [permission],
    }));
    expect(html).toContain('cuaApprovalTitle');
    expect(html).toContain('Notepad');
    expect(html).toContain('允许智能体自动操作此应用吗？');
    expect(html).toContain('允许后，智能体可以读取并操作此应用。');
    expect(html).toContain('本会话允许');
    expect(html).toContain('cuaApprovalRemember');
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('cuaApprovalQueue');
  });

  test('hides the remember option without a DSH remember pair and reports queued requests', () => {
    const noRemember: CoworkPermissionRequest = {
      ...permission,
      requestId: 'req-2',
      cuaApproval: {
        ...approval,
        questionId: 'cua-system-input',
        subjectName: undefined,
        subjectIcon: undefined,
        allowRemember: false,
        labels: { allow: 'Allow', deny: 'Deny' },
        display: undefined,
      },
    };
    const html = renderToStaticMarkup(createElement(CuaApprovalDock, {
      sessionId: 's',
      permissions: [permission, noRemember],
    }));
    expect(html).toContain('cuaApprovalRemember');
    expect(html).toContain('cuaApprovalQueue');

    const htmlNoRemember = renderToStaticMarkup(createElement(CuaApprovalDock, {
      sessionId: 's',
      permissions: [noRemember],
    }));
    expect(htmlNoRemember).not.toContain('cuaApprovalRemember');
  });

  test('ignores permissions that do not belong to this session or have no structured approval', () => {
    const otherSession = { ...permission, sessionId: 'other' };
    const plain = { ...permission, cuaApproval: undefined };
    expect(renderToStaticMarkup(createElement(CuaApprovalDock, {
      sessionId: 's',
      permissions: [otherSession, plain],
    }))).toBe('');
  });
});

