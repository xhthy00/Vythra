// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import type { SessionTaskUpdate } from '../../../shared/dshEngine/sessionTasks';
import type { CoworkMessage } from '../../types/cowork';
import { copyTextToClipboard } from '../../services/clipboard';
import { SessionJobs, appendLog } from './SessionJobs';
import { latestTaskSteps, SessionTaskDock, SessionTasksProvider } from './SessionTasks';

vi.mock('../../services/clipboard', () => ({ copyTextToClipboard: vi.fn(async () => true) }));
vi.mock('../../services/i18n', () => ({ i18nService: { t: (key: string) => key } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('legacy plans respect replacements, empty lists and prompt boundaries', () => {
  const tool = (toolName: string, toolInput: unknown) =>
    ({ type: 'tool_use', metadata: { toolName, toolInput } }) as CoworkMessage;
  const first = tool('update_plan', { plan: [{ step: 'one', status: 'pending' }] });
  const next = tool('progress_card', { plan: [{ title: 'two', status: 'running' }] });
  const todo = tool('todo_write', { todos: [{ content: 'third', status: 'completed' }] });
  expect(latestTaskSteps([first, next])).toMatchObject([{ primaryText: 'two', status: 'in_progress' }]);
  expect(latestTaskSteps([first, next, todo])).toMatchObject([{ primaryText: 'third' }]);
  expect(latestTaskSteps([todo], [])).toEqual([]);
  expect(latestTaskSteps([first, tool('progress_card', {})])).toEqual([]);
  expect(latestTaskSteps([first, { type: 'user' } as CoworkMessage])).toEqual([]);
});

test('large logs retain a bounded tail without mutating the previous frame', () => {
  const first = { chunks: [{ text: 'first', stderr: false }], truncated: false };
  const result = appendLog(first, [{ text: 'x'.repeat(30000) + 'last', stderr: true }], false);
  expect(result.truncated).toBe(true);
  expect(result.chunks).toHaveLength(1);
  expect(result.chunks[0].text).toHaveLength(24000);
  expect(result.chunks[0].text.endsWith('last')).toBe(true);
  expect(first.chunks[0].text).toBe('first');
});

test('renders both panels live, subscribes only on expansion and clears state across sessions', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const callbacks: ((update: SessionTaskUpdate) => void)[] = [];
  const controls = { selectJob: vi.fn(), stopJob: vi.fn(async () => true), dispose: vi.fn() };
  vi.stubGlobal('electron', { dshHost: {
    watchSessionTasks: (_id: string, listener: (update: SessionTaskUpdate) => void) => {
      callbacks.push(listener);
      return controls;
    },
    onConnectionChanged: () => () => {},
  } });
  const container = document.createElement('div');
  const root = createRoot(container);
  const render = (sessionId: string) => act(() => root.render(createElement(SessionTasksProvider, {
    sessionId, children: [
      createElement(SessionTaskDock, { key: sessionId, messages: [] }),
      createElement(SessionJobs, { key: 'jobs', onNotify: vi.fn() }),
    ],
  })));
  const click = async (selector: string) => act(async () => { container.querySelector<HTMLButtonElement>(selector)!.click(); });
  try {
    render('one');
    expect(container.textContent).toBe('');
    act(() => {
      callbacks[0]({ type: 'todos', todos: [{ content: 'build', status: 'in_progress' }, { content: 'test', status: 'pending' }] });
      callbacks[0]({ type: 'jobs', jobs: [{ id: 'a', label: 'vite build', status: 'running', startedAt: Date.now() }] });
    });
    expect(container.textContent).toContain('1 coworkTodoInProgress · 1 coworkTodoPending');
    const header = () => container.querySelector('section[aria-label=coworkTaskDock] button');
    expect(header()?.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('ul')).toBeNull();
    await click('section button');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    const completed = [{ content: 'build', status: 'completed' as const }];
    act(() => callbacks[0]({ type: 'todos', todos: completed }));
    expect(header()?.getAttribute('aria-expanded')).toBe('true');
    expect(header()?.textContent).toContain('1 coworkTodoCompleted');
    expect(container.querySelector('li')?.textContent).toBe('build');
    act(() => callbacks[0]({ type: 'todos', todos: [] }));
    expect(header()).toBeNull();
    act(() => callbacks[0]({ type: 'todos', todos: completed }));
    expect(header()?.getAttribute('aria-expanded')).toBe('true');
    await click('section button');
    expect(container.querySelector('ul')).toBeNull();
    expect(controls.selectJob).not.toHaveBeenCalled();
    await click('[aria-label=coworkBackgroundJobs] button');
    expect(controls.selectJob).toHaveBeenCalledWith('a');
    act(() => callbacks[0]({ type: 'output', jobId: 'a', chunks: [{ text: 'working', stderr: false }], truncated: false }));
    expect(container.querySelector('pre')?.textContent).toBe('working');
    await click('button[aria-label^=stop]');
    expect(controls.stopJob).toHaveBeenCalledWith('a');
    await click('code + button');
    expect(copyTextToClipboard).toHaveBeenCalledWith('vite build');
    await click('[aria-label=coworkBackgroundJobs] button');
    expect(controls.selectJob).toHaveBeenLastCalledWith(null);
    render('two');
    expect(controls.dispose).toHaveBeenCalledOnce();
    act(() => callbacks[0]({ type: 'todos', todos: [{ content: 'stale', status: 'completed' }] }));
    expect(container.textContent).toBe('');
  } finally {
    act(() => root.unmount());
  }
});
