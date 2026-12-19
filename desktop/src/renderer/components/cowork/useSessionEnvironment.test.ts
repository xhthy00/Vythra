// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import type { SessionTaskUpdate } from '../../../shared/dshEngine/sessionTasks';
import { copyTextToClipboard } from '../../services/clipboard';
import { formatTaskWorkspaceDisplay } from '../agentSidebar/taskHoverCard';
import { SessionTasksProvider } from './SessionTasks';
import { environmentFolderLabel, panelLayout, useSessionEnvironment } from './useSessionEnvironment';

vi.mock('../../services/clipboard', () => ({ copyTextToClipboard: vi.fn() }));
vi.mock('../../services/i18n', () => ({ i18nService: { t: (key: string) => key } }));

const cwd = 'D:\\develop\\git-repo\\big-data\\comp';
let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  localStorage.clear();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

test.each([
  [cwd, 'comp', 'D:\\develop\\git-repo\\big-data'],
  ['C:\\Users\\alice\\project\\', 'project', '~'],
  ['/home/alice/work/project/', 'project', '~/work'],
  ['D:\\work', 'work', 'D:\\'],
  ['D:\\', 'D:\\', ''],
  ['/work', 'work', '/'],
  ['/', '/', ''],
  ['\\\\server\\share\\folder', 'folder', '\\\\server\\share'],
])('formats %s without repeating the folder name', (path, name, parent) => {
  expect(environmentFolderLabel(formatTaskWorkspaceDisplay(path)!)).toEqual({ name, parent });
});

test('reserves only missing gutter space and caps wide panels', () => {
  expect(panelLayout(1154).dockable).toBe(false);
  expect(panelLayout(1155)).toEqual({ dockable: true, reserve: 308, panelWidth: 300 });
  expect(panelLayout(1463)).toEqual({ dockable: true, reserve: 0, panelWidth: 300 });
  expect(panelLayout(1523).panelWidth).toBe(330);
  expect(panelLayout(1700).panelWidth).toBe(360);
});

function mount() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const options = {
    sessionId: 'one', cwd, availableWidth: 1180, enabled: true,
    onOpenFiles: vi.fn(), onOpenFolder: vi.fn(), onNotify: vi.fn(),
  };
  function View() {
    const { toggle, panel, rowStyle } = useSessionEnvironment(options);
    return createElement('div', { style: rowStyle }, toggle, panel);
  }
  const render = (props: Partial<typeof options> = {}) => {
    Object.assign(options, props);
    act(() => root.render(createElement(View)));
  };
  unmount = () => {
    act(() => root.unmount());
    container.remove();
  };
  const click = (selector: string) => act(() => container.querySelector<HTMLButtonElement>(selector)!.click());
  const escape = () => act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  render();
  return { container, render, click, escape, options };
}

test('docking reserves transcript padding without a flex spacer beside the scrollport', () => {
  const { container, render, click } = mount();
  const row = container.firstElementChild as HTMLElement;
  const inset = () => row.style.getPropertyValue('--chat-end-inset');
  expect(row.style.getPropertyValue('--chat-scrollbar-width')).toBe('5px');
  expect(row.style.getPropertyValue('--chat-scrollbar-edge')).toBe('2px');
  expect(inset()).toBe('283px');
  expect(row.children).toHaveLength(2); // toggle + absolute panel
  click('button');
  expect(inset()).toBe('0px');
  click('button');
  expect(inset()).toBe('283px');
  render({ availableWidth: 820 });
  click('button');
  expect(inset()).toBe('0px');
});

test('docking survives a preview and remembers a hidden panel across remounts', () => {
  const { container, render, click } = mount();
  expect(container.querySelector('aside')?.textContent).toContain('comp');
  render({ enabled: false });
  expect(container.textContent).toBe('');
  render({ enabled: true });
  expect(container.querySelector('aside')).toBeTruthy();
  click('button');
  expect(container.querySelector('aside')?.inert).toBe(true);
  unmount?.();
  const next = mount();
  expect(next.container.querySelector('aside')?.inert).toBe(true);
  next.render({ cwd: '  ' });
  expect(next.container.querySelector('button')).toBeTruthy();
  next.click('button');
  expect(next.container.querySelector('[data-directory-row]')).toBeNull();
  expect(next.container.querySelector('aside')?.inert).toBe(false);
});

test('a quick reversal keeps the same card, closes actions and restores keyboard access', () => {
  const { container, click } = mount();
  const card = container.querySelector('aside')!;
  click('[data-directory-row]');
  click('button');
  expect(card.getAttribute('aria-hidden')).toBe('true');
  expect(card.inert).toBe(true);
  expect(container.querySelector('[role=group]')).toBeNull();
  click('button');
  expect(container.querySelector('aside')).toBe(card);
  expect(card.inert).toBe(false);
  expect(card.getAttribute('aria-hidden')).toBe('false');
});

test('directory actions use the full session path and close when the session changes', async () => {
  const { container, click, render, options } = mount();
  vi.mocked(copyTextToClipboard).mockResolvedValue(true);
  click('[data-directory-row]');
  click('[role=group] button:nth-child(2)');
  await act(async () => {});
  expect(copyTextToClipboard).toHaveBeenCalledWith(cwd);
  expect(options.onNotify).toHaveBeenCalledWith('copied');
  click('[data-directory-row]');
  click('[role=group] button:first-child');
  expect(options.onOpenFiles).toHaveBeenCalledTimes(1);
  click('[data-directory-row]');
  render({ sessionId: 'two', cwd: '/home/alice/next' });
  expect(container.querySelector('[role=group]')).toBeNull();
  expect(container.textContent).not.toContain('alice');
  click('[data-directory-row]');
  click('[role=group] button:last-child');
  expect(options.onOpenFolder).toHaveBeenCalledWith('/home/alice/next');
});

test('narrow overlay closes on Escape, outside click and session switch without changing docking', () => {
  const { render, container, click, escape } = mount();
  render({ availableWidth: 760 });
  expect(container.querySelector('aside')?.inert).toBe(true);
  click('button');
  click('[data-directory-row]');
  escape();
  expect(container.querySelector('[role=group]')).toBeNull();
  expect(container.querySelector('aside')?.inert).toBe(false);
  escape();
  expect(document.activeElement).toBe(container.querySelector('button'));
  expect(container.querySelector('aside')?.inert).toBe(true);
  click('button');
  act(() => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
  expect(container.querySelector('aside')?.inert).toBe(true);
  click('button');
  render({ sessionId: 'other' });
  expect(container.querySelector('aside')?.inert).toBe(true);
  render({ availableWidth: 1280 });
  expect(container.querySelector('aside')?.inert).toBe(false);
});

test('a collapsed directory menu does not consume overlay Escape', () => {
  const { render, click, escape, container } = mount();
  render({ availableWidth: 760 });
  click('button');
  click('[data-directory-row]');
  click('section[aria-label=coworkEnvironment] button');
  escape();
  expect(container.querySelector('aside')?.inert).toBe(true);
});

test('the environment heading collapses only its own content', () => {
  const { container, click } = mount();
  click('[data-directory-row]');
  expect(container.querySelector('[role=group]')).toBeTruthy();
  click('section[aria-label=coworkEnvironment] button');
  expect(container.querySelector('[data-directory-row]')).toBeNull();
  expect(container.querySelector('aside')?.inert).toBe(false);
  click('section[aria-label=coworkEnvironment] button');
  expect(container.querySelector('[data-directory-row]')).toBeTruthy();
  expect(container.querySelector('[role=group]')).toBeNull();
});

test('a running background job draws the toggle glow and opens the island when hidden', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let publish!: (update: SessionTaskUpdate) => void;
  vi.stubGlobal('electron', { dshHost: {
    watchSessionTasks: (_id: string, listener: (update: SessionTaskUpdate) => void) => {
      publish = listener;
      return { setPanelVisible: vi.fn(), selectJob: vi.fn(), stopJob: vi.fn(async () => true), dispose: vi.fn() };
    },
    onConnectionChanged: () => () => {},
  } });
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const options = {
    sessionId: 'one', cwd, availableWidth: 1180, enabled: true,
    onOpenFiles: vi.fn(), onOpenFolder: vi.fn(), onNotify: vi.fn(),
  };
  function View() {
    const { toggle, panel } = useSessionEnvironment(options);
    return createElement('div', null, toggle, panel);
  }
  try {
    await act(async () => root.render(createElement(SessionTasksProvider, { sessionId: 'one', children: createElement(View) })));
    let button = container.querySelector<HTMLButtonElement>('[data-session-panel-toggle]')!;
    expect(button.hasAttribute('data-running')).toBe(false);
    expect(button.querySelector('.session-panel-toggle-glyph')?.hasAttribute('data-collapsed')).toBe(false);

    await act(async () => publish({
      type: 'jobs',
      jobs: [{ id: 'j', label: 'build', status: 'running', startedAt: 1 }],
    }));
    button = container.querySelector<HTMLButtonElement>('[data-session-panel-toggle]')!;
    expect(button.getAttribute('data-running')).toBe('');
    expect(button.querySelector('.session-panel-toggle-glyph')?.hasAttribute('data-collapsed')).toBe(false);

    act(() => button.click());
    button = container.querySelector<HTMLButtonElement>('[data-session-panel-toggle]')!;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.querySelector('.session-panel-toggle-glyph')?.hasAttribute('data-collapsed')).toBe(true);
    expect([...button.querySelectorAll('.session-panel-toggle-part')].some(part => !part.hasAttribute('data-collapsed'))).toBe(true);
    expect(button.textContent).toContain('coworkBackgroundJobs');
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
