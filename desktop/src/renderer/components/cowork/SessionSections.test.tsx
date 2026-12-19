// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach,expect, test, vi } from 'vitest';

import type { SessionTaskUpdate } from '../../../shared/dshEngine/sessionTasks';
import { foldedActivities, moveSection, registerSessionPanelEntry } from './sessionPanelRegistry';
import { SessionSections } from './SessionSections';
import { SessionTasksProvider } from './SessionTasks';

vi.mock('../../services/i18n', () => ({ i18nService: { t: (key: string) => key, getLanguage: () => 'zh' } }));
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

test('fixes Environment first and folds lower-weight activity until the ten-row budget is met', () => {
  const ids = ['environment', 'agents', 'jobs'];
  expect(moveSection(ids, 'agents', 'environment')).toEqual(ids);
  expect(moveSection(ids, 'jobs', 'agents')).toEqual(['environment', 'jobs', 'agents']);
  const groups = [
    { id: 'jobs', ongoing: 2, weights: [3, 3, 1, 1, 1, 1] },
    { id: 'agents', ongoing: 6, weights: [3, 3, 3, 3, 3, 3] },
  ];
  expect([...foldedActivities(groups)]).toEqual([['jobs', 2]]);
  expect(foldedActivities(groups.slice(0, 1)).size).toBe(0);
});

test('shows live sections without a folder, keeps activity on collapse, and never auto-discovers business data', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let publish!: (update: SessionTaskUpdate) => void;
  const semantic = vi.fn(async () => ({
    selected: 'one',
    datasets: [{ id: 'one', name: 'EDU', model: 'edu-v2', version: 'abc12345' }],
  }));
  vi.stubGlobal('electron', {
    dshHost: {
      semantic,
      onConnectionChanged: () => () => {},
      watchSessionTasks: (_: string, fn: typeof publish) => {
        publish = fn;
        return { dispose: vi.fn() };
      },
    },
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  const dispose = registerSessionPanelEntry(({ sessionId }) => ({
    id: 'demo',
    title: 'Demo',
    order: 1,
    body: sessionId,
  }));
  try {
    const props = { sessionId: 'test-session', agentId: 'main' };
    await act(async () =>
      root.render(
        <SessionTasksProvider sessionId={props.sessionId}>
          <SessionSections {...props} onNotify={vi.fn()}>
            {null}
          </SessionSections>
        </SessionTasksProvider>,
      ),
    );
    expect(container.textContent).toContain('edu-v2');
    expect(container.textContent).toContain('test-session');
    expect(container.querySelector('.session-panel-detail')?.textContent).toContain('已选择模型');
    expect(container.querySelector('.session-panel-trailing.text-xs')?.textContent).toBe('abc12345');
    expect(container.querySelector('section[aria-label="Demo"] .session-panel-fold')).toBeTruthy();
    act(() => {
      publish({
        type: 'environment',
        host: 'dev-host',
        team: [{ id: '1', status: 'in_progress', subject: 'Review report' }],
      });
      publish({ type: 'jobs', jobs: [{ id: '1', label: 'Build', startedAt: Date.now(), status: 'running' }] });
    });
    expect(container.textContent).toContain('Review report');
    expect(container.textContent).toContain('dev-host');
    expect(container.querySelector('section[aria-label="coworkEnvironment"] .session-panel-fold')).toBeTruthy();
    expect(container.querySelector('section[aria-label="coworkBackgroundJobs"] .session-panel-count')?.textContent).toBe('1');
    expect(container.querySelector('section[aria-label="coworkBackgroundJobs"] .session-panel-fold')).toBeTruthy();
    const handle = container.querySelector<HTMLButtonElement>('section[aria-label="Demo"] [draggable="true"]')!;
    act(() => { handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    const saved = JSON.parse(localStorage.getItem('vythra:sessionPanel:order') || '[]');
    expect(saved.slice(0, 2)).toEqual(['semantic', 'demo']);
    expect(saved).not.toContain('environment');
    const button = container.querySelector<HTMLButtonElement>(
      'section[aria-label="coworkBackgroundJobs"] button',
    )!;
    act(() => button.click());
    expect(container.textContent).not.toContain('Build');
    act(() => dispose());
    expect(container.textContent).not.toContain('Demo');
    expect(semantic.mock.calls).toEqual([[{ action: 'list', session: 'test-session', agent: 'main' }]]);
    const latest = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '最近一次查询结果');
    await act(async () => latest!.click());
    expect(semantic).toHaveBeenLastCalledWith({ action: 'result', session: 'test-session', agent: 'main' });
    expect(container.textContent).toContain('暂无查询结果');
  } finally {
    act(() => root.unmount());
    dispose();
  }
});
