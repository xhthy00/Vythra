// @vitest-environment happy-dom
import { localThinkingMetadata } from '@shared/providers/modelThinking';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { expect, test, vi } from 'vitest';

import { ReasoningEditor } from './settings/ReasoningEditor';
import type { LocalReasoning } from '@shared/providers/modelThinking';
import { i18nService } from '../services/i18n';
import { store } from '../store';
import { setAvailableModels } from '../store/slices/modelSlice';
import ModelSelector from './ModelSelector';

test('composer opens level choices, applies one and disables them after settings change', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const plain = { id: 'plain', name: 'Plain', providerKey: 'openai' };
  const model = { id: 'demo', name: 'Demo', providerKey: 'openai', ...localThinkingMetadata({
    supportsThinking: true,
    reasoningLevels: { defaultLevel: 'medium', options: [
      { level: 'medium', apiValue: 'standard' }, { level: 'high', apiValue: 'strong' },
    ] },
  }) };
  const onChange = vi.fn();
  const button = (text: string) => Array.from(container.querySelectorAll('button'))
    .find(item => item.textContent?.includes(text))!;
  const open = () => act(() => container.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
  const previous = store.getState().model.availableModels;
  try {
    store.dispatch(setAvailableModels([model, plain]));
    act(() => root.render(createElement(Provider, { store, children: createElement(ModelSelector, {
      value: model, onChange, showModelSummary: true, thinkingLevel: null,
    }) })));
    open();
    act(() => button(i18nService.t('reasoningTitle')).click());
    expect(container.querySelector('[aria-pressed=true]')?.textContent).toBe('Medium');
    act(() => button('High').click());
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'demo' }),
      expect.objectContaining({ thinkingOnly: true, thinkingLevel: 'high' }));
    act(() => { store.dispatch(setAvailableModels([{ ...model, supportsThinking: false, thinkingConfig: undefined }, plain])); });
    open();
    expect(button(i18nService.t('reasoningTitle')).disabled).toBe(true);
    act(() => button(i18nService.t('model') + 'Demo').click());
    act(() => button('Plain').click());
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'plain' }), expect.anything());
  } finally {
    act(() => root.unmount());
    container.remove();
    store.dispatch(setAvailableModels(previous));
    vi.unstubAllGlobals();
  }
});

test('editor adds effort levels and replaces a removed default', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let value: LocalReasoning | undefined;
  function render(next?: LocalReasoning) {
    value = next;
    root.render(createElement(ReasoningEditor, { value, onChange: render }));
  }
  function click(selector: string) {
    act(() => container.querySelector<HTMLElement>(selector)!.click());
  }
  try {
    act(() => render());
    click('[role=switch]');
    expect(value?.defaultLevel).toBe('medium');
    expect(value?.options.map(row => row.level)).toEqual(['low', 'medium', 'high']);
    click('section > button');
    expect(value?.options).toHaveLength(4);
    click('input[type=radio]');
    expect(value?.defaultLevel).toBe('low');
    click('button[aria-label$=" low"]');
    expect(value?.defaultLevel).toBe('medium');
    click('[role=switch]');
    expect(value).toBeUndefined();
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
