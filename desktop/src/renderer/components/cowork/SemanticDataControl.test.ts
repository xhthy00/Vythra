// @vitest-environment happy-dom
import { configureStore } from '@reduxjs/toolkit';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { SemanticRequest, SemanticView } from '../../../shared/dshEngine/semantic';
import SemanticDataControl from './SemanticDataControl';

vi.mock('../../services/i18n', () => ({ i18nService: { t: (key: string) => key } }));

const dataset = { id: 'd1', name: '教育质量分析', model: 'scores', version: 'a'.repeat(64), gateway: false };
const snapshot = {
  id: 'r1', dataset: 'edu / scores', version: 'a'.repeat(64), time: '2026-01-01T00:00:00.000Z',
  columns: ['均分', '有效人数'], rows: [[40, 2]], details: ['plan-1', 'exec-1'], truncated: false,
};

let semantic: ReturnType<typeof vi.fn>;
let container: HTMLDivElement;
let root: Root;
let toasts: Event[];

type Handlers = Partial<Record<SemanticRequest['action'], (request: SemanticRequest) => SemanticView | Promise<SemanticView>>>;

async function render(props: { sessionId?: string; isStreaming?: boolean } = {}, handlers: Handlers = {}, currentAgentId = 'main') {
  const state = { agent: { currentAgentId }, auth: { ownerAccountKey: 'local', accountGeneration: 1 } };
  const store = configureStore({ reducer: (current = state) => current });
  semantic = vi.fn(async (request: SemanticRequest): Promise<SemanticView> => {
    const handler = handlers[request.action];
    if (handler) return handler(request);
    if (request.action === 'list') {
      return {
        datasets: [dataset], selected: request.session ? 'd1' : '', locked: request.session ? 'd1' : undefined,
        tasks: [{ id: 't1', name: '日报', dataset: undefined }],
      };
    }
    if (request.action === 'result') return { snapshot };
    if (request.action === 'export') return { snapshot, saved: true };
    // The main process answers every action with the workspace state, tasks included.
    return { datasets: [dataset], selected: request.dataset ?? '', tasks: [{ id: 't1', name: '日报', dataset: undefined }] };
  });
  vi.stubGlobal('electron', { dshHost: { semantic } });
  await act(async () => {
    root.render(createElement(Provider, {
      store,
      children: createElement(SemanticDataControl, props),
    }));
  });
}

const trigger = () => container.querySelector<HTMLButtonElement>('[data-semantic-data-control] button');
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const buttonWithText = (scope: ParentNode, text: string) =>
  [...scope.querySelectorAll('button')].find(button => button.textContent?.includes(text));
const click = async (element: Element | undefined | null) => {
  await act(async () => {
    (element as HTMLElement).click();
  });
};
const calls = (action: SemanticRequest['action']) =>
  semantic.mock.calls.map(([request]) => request as SemanticRequest).filter(request => request.action === action);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  toasts = [];
  vi.spyOn(window, 'dispatchEvent').mockImplementation((event: Event) => {
    if (event.type === 'app:showToast') toasts.push(event);
    return true;
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('lists datasets for the session, opens the panel and loads the latest result', async () => {
  await render({ sessionId: 's1' });
  expect(trigger()?.textContent).toBe('semanticDataLabel教育质量分析');
  expect(calls('list')[0]).toEqual({ action: 'list', session: 's1', agent: 'main', task: 'show' });
  expect(dialog()).toBeNull();

  await click(trigger());
  expect(dialog()?.textContent).toContain('semanticDataLocked');
  expect(dialog()?.textContent).toContain('教育质量分析');
  expect(dialog()?.textContent).toContain('日报');
  expect(calls('result')[0]).toEqual({ action: 'result', session: 's1', agent: 'main' });
  expect(dialog()?.querySelector('table')?.textContent).toContain('40');
  expect(dialog()?.textContent).toContain('exec-1');
});

test('dismisses the sidebar dialog on native Escape cancellation and backdrop clicks', async () => {
  await render();
  await click(trigger());
  act(() => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); });
  expect(dialog()).toBeNull();
  await click(trigger());
  await click(dialog());
  expect(dialog()).toBeNull();
  expect(calls('select')).toHaveLength(0);
});

test('keeps the dataset name and icon stable until the next agent binding resolves', async () => {
  await render({ sessionId: 's1' });
  const icon = trigger()?.querySelector('svg')?.getAttribute('class');
  await click(trigger());
  let finish!: (value: SemanticView) => void;
  const pending = new Promise<SemanticView>(resolve => { finish = resolve; });
  await render({ sessionId: 's2' }, { list: () => pending }, 'other');
  expect(dialog()).toBeNull();
  expect(trigger()?.textContent).toBe('semanticDataLabel教育质量分析');
  expect(trigger()?.querySelector('svg')?.getAttribute('class')).toBe(icon);
  expect(trigger()?.disabled).toBe(true);
  await act(async () => { finish({ datasets: [{ ...dataset, name: '销售分析' }], selected: 'd1' }); });
  expect(trigger()?.textContent).toBe('semanticDataLabel销售分析');
  expect(trigger()?.disabled).toBe(false);
  await render({}, {}, 'other');
  expect(trigger()?.textContent).toBe('semanticDataLabel');
});

test('does not clear the name between chats sharing a dataset', async () => {
  const same = { datasets: [{ ...dataset, name: 'edu-v2' }], selected: 'd1' };
  await render({ sessionId: 's1' }, { list: () => same });
  let finish!: (value: SemanticView) => void;
  const pending = new Promise<SemanticView>(resolve => { finish = resolve; });
  await render({ sessionId: 's2' }, { list: () => pending }, 'other');
  expect(trigger()?.textContent).toBe('semanticDataLabeledu-v2');
  await act(async () => { finish(same); });
  expect(trigger()?.textContent).toBe('semanticDataLabeledu-v2');
});

test('a late list failure cannot hide the current agent’s row', async () => {
  let finish!: (value: SemanticView) => void;
  const pending = new Promise<SemanticView>(resolve => { finish = resolve; });
  await render({}, { list: () => pending });
  await render({ sessionId: 's2' }, {}, 'other');
  await act(async () => { finish({ error: '无权访问' }); });
  expect(trigger()?.textContent).toBe('semanticDataLabel教育质量分析');
});

test('ignores late results from the previous session', async () => {
  let finish!: (value: SemanticView) => void;
  const pending = new Promise<SemanticView>(resolve => { finish = resolve; });
  await render({ sessionId: 's1' }, { result: () => pending });
  await click(trigger());
  await render({ sessionId: 's2' }, { result: () => ({ snapshot: null }) });
  await click(trigger());
  await act(async () => { finish({ snapshot, datasets: [], selected: '' }); });
  expect(dialog()).not.toBeNull();
  expect(dialog()?.querySelector('table')).toBeNull();
  expect(trigger()?.textContent).toContain('教育质量分析');
});

test('distinguishes an older desktop process from an empty discovery response', async () => {
  let old = true;
  await render({}, {
    list: () => ({ datasets: [] }),
    discover: () => old ? { datasets: [] } : { options: [] },
  });
  await click(trigger());
  for (const [selector, value] of [['url', 'http://127.0.0.1:8090'], ['password', 'x'.repeat(40)]]) {
    const input = dialog()!.querySelector<HTMLInputElement>('input[type=' + selector + ']')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  await click(buttonWithText(dialog()!, 'semanticDataTest'));
  expect(dialog()?.textContent).toContain('semanticDataRestart');
  expect(dialog()?.textContent).not.toContain('semanticDataEmpty');
  old = false;
  await click(buttonWithText(dialog()!, 'semanticDataTest'));
  expect(dialog()?.textContent).toContain('semanticDataEmpty');
  expect(dialog()?.textContent).not.toContain('semanticDataRestart');
});

test('discovers datasets and saves a connection without a file picker', async () => {
  const option = { bundle_id: 'edu-v2', model: 'edu-v2', binding_id: 'b'.repeat(32), scope: 'bundle' as const, manifest_hash: 'a'.repeat(64) };
  await render({}, {
    list: () => ({ datasets: [] }),
    discover: () => ({ options: [option] }),
    configure: () => ({ saved: true, datasets: [dataset] }),
  });
  await click(trigger());
  const fill = async (selector: string, value: string) => {
    const input = dialog()!.querySelector<HTMLInputElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  await fill('input[type=url]', 'https://semantic.example.com');
  await fill('input[type=password]', 'x'.repeat(40));
  await click(buttonWithText(dialog()!, 'semanticDataTest'));
  expect(dialog()?.querySelectorAll('select')[1].textContent).toBe('edu-v2');
  expect(dialog()?.querySelectorAll('input')).toHaveLength(2);
  expect(dialog()?.textContent).toContain('semanticDataBound');
  await fill('input[type=password]', 'y'.repeat(40));
  expect(dialog()?.textContent).not.toContain('edu-v2');
  await click(buttonWithText(dialog()!, 'semanticDataTest'));
  await click(buttonWithText(dialog()!, 'semanticDataSave'));
  expect(calls('configure')[0]).toMatchObject({ option, connection: { token: 'y'.repeat(40), gateway: false } });
  expect(dialog()?.querySelector('input[type=password]')).toBeNull();
  expect(calls('select')).toHaveLength(0);
});

test('only writes session overrides when selecting or disabling a model in the sidebar', async () => {
  await render({ sessionId: 's1' }, { list: () => ({ datasets: [dataset], selected: 'd1' }) });
  await click(trigger());
  expect(dialog()?.textContent).toContain('semanticDataSession');
  await click(buttonWithText(dialog()!, 'semanticDataNone'));
  await click(buttonWithText(dialog()!, '教育质量分析'));
  expect(calls('select')).toEqual([
    { action: 'select', dataset: '', session: 's1', agent: 'main' },
    { action: 'select', dataset: 'd1', session: 's1', agent: 'main' },
  ]);
});

test('manages connections and tasks without allowing agent default changes in the sidebar', async () => {
  await render();
  expect(trigger()?.textContent).toBe('semanticDataLabel');
  await click(trigger());
  expect(dialog()?.textContent).toContain('semanticDataManage');
  expect(dialog()?.textContent).toContain('教育质量分析');
  expect(dialog()?.querySelector('[role="menuitemradio"]')).toBeNull();
  expect(calls('select')).toHaveLength(0);

  await click(buttonWithText(dialog()!, 'semanticDataInspect'));
  expect(calls('inspect')[0]).toMatchObject({ action: 'inspect', dataset: 'd1' });
  await click(buttonWithText(dialog()!, 'semanticDataForget'));
  expect(calls('forget')[0]).toMatchObject({ action: 'forget', dataset: 'd1' });
  await click(buttonWithText(dialog()!, 'semanticDataAdd'));
  await click(buttonWithText(dialog()!, 'semanticDataCancel'));

  const select = dialog()!.querySelector('select')!;
  await act(async () => {
    select.value = 'd1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(calls('task')[0]).toMatchObject({ action: 'task', task: 't1', dataset: 'd1' });
  expect(dialog()!.querySelector('[role="alert"]')).toBeNull();
});

test('exports the shown result by id and confirms the saved file', async () => {
  await render({ sessionId: 's1' });
  await click(trigger());
  await click(buttonWithText(dialog()!, 'semanticDataResultExport'));
  expect(calls('export')[0]).toEqual({ action: 'export', resultId: 'r1', session: 's1', agent: 'main' });
  expect(toasts.map(event => (event as CustomEvent<string>).detail)).toEqual(['semanticDataResultExported']);
});

test('shows a rejected switch in the panel and hides the control when the account has no access', async () => {
  await render({ sessionId: 's1' }, {
    select: () => ({ error: '请新开会话再切换数据集' }),
  });
  await click(trigger());
  await click(buttonWithText(dialog()!, 'semanticDataNone'));
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe('请新开会话再切换数据集');

  await render({}, { list: () => ({ error: '当前账户无权访问业务数据' }) });
  expect(container.querySelector('[data-semantic-data-control]')).toBeNull();
});

test('announces why a turn lost business data once and keeps it visible on the trigger', async () => {
  const handlers: Handlers = { list: () => ({ datasets: [dataset], selected: 'd1', issue: '连接配置已变更，请重新导入审核' }) };
  await render({ sessionId: 's1' }, handlers);
  expect(toasts.map(event => (event as CustomEvent<string>).detail)).toEqual(['semanticDataUnavailable：连接配置已变更，请重新导入审核']);
  expect(trigger()?.getAttribute('title')).toContain('连接配置已变更');
  await click(trigger());
  expect(dialog()?.textContent).toContain('连接配置已变更，请重新导入审核');

  const state = { agent: { currentAgentId: 'main' }, auth: { ownerAccountKey: 'local', accountGeneration: 1 } };
  const store = configureStore({ reducer: (current = state) => current });
  for (const isStreaming of [true, false]) {
    await act(async () => {
      root.render(createElement(Provider, {
        store,
        children: createElement(SemanticDataControl, { sessionId: 's1', isStreaming }),
      }));
    });
  }
  expect(toasts).toHaveLength(1);
  expect(calls('list')).toHaveLength(3);
});
