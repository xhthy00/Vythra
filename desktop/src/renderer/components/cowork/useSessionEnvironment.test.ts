// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { copyTextToClipboard } from '../../services/clipboard';
import { formatTaskWorkspaceDisplay } from '../agentSidebar/taskHoverCard';
import { environmentFolderLabel, useSessionEnvironment } from './useSessionEnvironment';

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

function mount() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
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
  expect(next.container.querySelector('button')).toBeNull();
});

test('a quick reversal keeps the same card, closes actions and restores keyboard access', () => {
  const { container, click } = mount();
  const card = container.querySelector('aside')!;
  click('aside button');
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
  click('aside button');
  click('[role=group] button:nth-child(2)');
  await act(async () => {});
  expect(copyTextToClipboard).toHaveBeenCalledWith(cwd);
  expect(options.onNotify).toHaveBeenCalledWith('copied');
  click('aside button');
  click('[role=group] button:first-child');
  expect(options.onOpenFiles).toHaveBeenCalledTimes(1);
  click('aside button');
  render({ sessionId: 'two', cwd: '/home/alice/next' });
  expect(container.querySelector('[role=group]')).toBeNull();
  expect(container.textContent).not.toContain('alice');
  click('aside button');
  click('[role=group] button:last-child');
  expect(options.onOpenFolder).toHaveBeenCalledWith('/home/alice/next');
});

test('narrow overlay closes on Escape, outside click and session switch without changing docking', () => {
  const { render, container, click, escape } = mount();
  render({ availableWidth: 760 });
  expect(container.querySelector('aside')?.inert).toBe(true);
  click('button');
  click('aside button');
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
