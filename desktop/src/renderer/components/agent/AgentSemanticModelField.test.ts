// @vitest-environment happy-dom
import { configureStore } from '@reduxjs/toolkit';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { SemanticRequest, SemanticView } from '../../../shared/dshEngine/semantic';
import { useAgentSemanticModel } from './AgentSemanticModelField';

vi.mock('../../services/i18n', () => ({ i18nService: { t: (key: string) => key } }));

const dataset = { id: 'edu', name: '教育', model: 'edu-v2', version: 'a'.repeat(64), gateway: false };
const semantic = vi.fn(async (req: SemanticRequest): Promise<SemanticView> =>
  req.action === 'list' ? { datasets: [dataset], selected: 'edu' } : { selected: req.dataset });
const store = configureStore({ reducer: (state = { auth: { ownerAccountKey: 'local', accountGeneration: 1 } }) => state });
let container: HTMLDivElement;
let root: Root;
let form: ReturnType<typeof useAgentSemanticModel>;

function Form({ open, agent }: { open: boolean; agent: string | null }) {
  form = useAgentSemanticModel(open, agent, false);
  return form.field;
}

async function render(agent: string | null, open = true) {
  await act(async () => {
    root.render(createElement(Provider, { store, children: createElement(Form, { open, agent }) }));
  });
}

const select = () => container.querySelector('select')!;
function choose(value: string) {
  act(() => {
    select().value = value;
    select().dispatchEvent(new Event('change', { bubbles: true }));
  });
}

beforeEach(() => {
  semantic.mockClear();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('electron', { dshHost: { semantic } });
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

test('creation starts unbound, discards cancelled changes and saves only to the newly allocated ID', async () => {
  await render(null);
  expect(select().value).toBe('');
  expect(select().textContent).toContain('edu-v2');
  choose('edu');
  expect(form.dirty).toBe(true);
  await render(null, false);
  await render(null);
  expect(select().value).toBe('');
  await form.save('other');
  expect(semantic.mock.calls.every(([request]) => request.action === 'list')).toBe(true);
  choose('edu');
  await form.save('created');
  expect(semantic).toHaveBeenLastCalledWith({ action: 'select', agent: 'created', dataset: 'edu' });
});

test('editing loads the target agent, skips unchanged defaults and allows clearing on save', async () => {
  await render('analyst');
  expect(semantic).toHaveBeenCalledWith({ action: 'list', agent: 'analyst' });
  expect(select().value).toBe('edu');
  await form.save('analyst');
  choose('');
  expect(semantic).toHaveBeenCalledTimes(1);
  semantic.mockResolvedValueOnce({ error: 'failed' });
  await expect(form.save('analyst')).rejects.toThrow();
  expect(form.dirty).toBe(true);
  await form.save('analyst');
  expect(semantic).toHaveBeenLastCalledWith({ action: 'select', agent: 'analyst', dataset: '' });
});

test('ignores stale lists when switching agents and guides users with no connections', async () => {
  let finish!: (view: SemanticView) => void;
  semantic.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await render('first');
  expect(select().disabled).toBe(true);
  semantic.mockResolvedValueOnce({ datasets: [] });
  await render('second');
  await act(async () => { finish({ datasets: [dataset], selected: 'edu' }); });
  expect(select().disabled).toBe(true);
  expect(container.textContent).toContain('semanticDataNoConnections');
  expect(container.textContent).not.toContain('edu-v2');
});
