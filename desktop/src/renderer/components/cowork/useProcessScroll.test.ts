// @vitest-environment happy-dom

import { act, createElement, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

import ActivityGroupBlock from './ActivityGroupBlock';
import type { ActivityChunkEntry } from './messageDisplayUtils';
import { useProcessScroll } from './useProcessScroll';

class ResizeObserverStub {
  static instances = new Set<ResizeObserverStub>();
  private readonly callback: () => void;

  constructor(callback: () => void) {
    this.callback = callback;
    ResizeObserverStub.instances.add(this);
  }

  observe(): void {}
  disconnect(): void { ResizeObserverStub.instances.delete(this); }

  static notify(): void {
    for (const instance of [...ResizeObserverStub.instances]) instance.callback();
  }
}

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  ResizeObserverStub.instances.clear();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

test('opening a capped group applies the requested position and reports scroll edges', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  let api: ReturnType<typeof useProcessScroll> | undefined;

  function Harness({ open }: { open: boolean }) {
    const bodyRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    api = useProcessScroll(bodyRef, contentRef, open, true);
    return createElement('div', { ref: bodyRef, id: 'body' },
      createElement('div', { ref: contentRef, id: 'content' }));
  }

  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  unmount = () => {
    act(() => root.unmount());
    container.remove();
  };
  act(() => root.render(createElement(Harness, { open: false })));
  const body = container.querySelector<HTMLDivElement>('#body')!;
  let scrollTop = 0;
  Object.defineProperty(body, 'clientHeight', { configurable: true, value: 100 });
  Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 300 });
  Object.defineProperty(body, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => { scrollTop = value; },
  });

  act(() => {
    api!.initialize('top');
    root.render(createElement(Harness, { open: true }));
  });
  act(() => ResizeObserverStub.notify());
  expect(body.scrollTop).toBe(0);
  expect(api!.edges).toEqual({ canScrollUp: false, canScrollDown: true });

  act(() => {
    scrollTop = 100;
    api!.events.onScroll?.({} as never);
  });
  expect(api!.edges).toEqual({ canScrollUp: true, canScrollDown: true });

  act(() => root.render(createElement(Harness, { open: false })));
  act(() => {
    api!.initialize('bottom');
    root.render(createElement(Harness, { open: true }));
  });
  act(() => ResizeObserverStub.notify());
  expect(body.scrollTop).toBe(200);
  expect(api!.edges).toEqual({ canScrollUp: true, canScrollDown: false });
});

const scrollableToolEntry = (index: number): ActivityChunkEntry => ({
  index,
  item: {
    type: 'tool_group',
    group: {
      type: 'tool_group',
      toolUse: { id: `tool-${index}`, type: 'tool_use', content: '', timestamp: 0, metadata: { toolName: 'exec' } },
      toolResult: { id: `tool-${index}-result`, type: 'tool_result', content: 'ok', timestamp: 0 },
    },
  },
});

test('expanding a settled activity group starts at the top and toggles fade edges from its scroll position', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  unmount = () => {
    act(() => root.unmount());
    container.remove();
  };
  const entries = [scrollableToolEntry(0), scrollableToolEntry(1), scrollableToolEntry(2)];
  const render = () => createElement(ActivityGroupBlock, {
    entries,
    renderEntry: (entry: ActivityChunkEntry) => createElement('div', { 'data-step': entry.index }),
  });

  act(() => root.render(render()));
  const header = container.querySelector<HTMLButtonElement>('[data-activity-run-summary] button')!;
  act(() => header.click());
  const body = container.querySelector<HTMLDivElement>('[data-activity-folded-steps]')!;
  expect(body).toBeTruthy();

  let scrollTop = 50;
  Object.defineProperty(body, 'clientHeight', { configurable: true, value: 100 });
  Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 400 });
  Object.defineProperty(body, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => { scrollTop = value; },
  });
  act(() => ResizeObserverStub.notify());

  // initialize('top') ran before the fold opened, so the stale 50px position is replaced.
  expect(body.scrollTop).toBe(0);
  expect(body.hasAttribute('data-scroll-up')).toBe(false);
  expect(body.getAttribute('data-scroll-down')).toBe('true');

  act(() => {
    scrollTop = 100;
    body.dispatchEvent(new Event('scroll'));
  });
  expect(body.getAttribute('data-scroll-up')).toBe('true');
  expect(body.getAttribute('data-scroll-down')).toBe('true');

  act(() => {
    scrollTop = 300;
    body.dispatchEvent(new Event('scroll'));
  });
  expect(body.getAttribute('data-scroll-up')).toBe('true');
  expect(body.hasAttribute('data-scroll-down')).toBe(false);
});
