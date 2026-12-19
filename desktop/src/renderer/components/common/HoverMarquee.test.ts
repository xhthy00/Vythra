// @vitest-environment happy-dom
import { act, createElement, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import HoverMarqueeText, { useHoverMarquee } from './HoverMarquee';

let container: HTMLDivElement;
let root: Root;

function Harness({ hold = false }: { hold?: boolean }) {
  const textRef = useRef<HTMLSpanElement>(null);
  const marquee = useHoverMarquee(textRef, { hold });
  return createElement(
    'div',
    {
      'data-testid': 'row',
      onPointerEnter: marquee.onPointerEnter,
      onPointerLeave: marquee.onPointerLeave,
    },
    createElement(
      HoverMarqueeText,
      { ref: textRef, id: 'title' },
      'A conversation title that is wider than its sidebar cell',
    ),
  );
}

async function render(hold = false) {
  await act(async () => {
    root.render(createElement(Harness, { hold }));
  });
}

const row = () => document.querySelector<HTMLElement>('[data-testid="row"]')!;
const title = () => document.querySelector<HTMLElement>('#title')!;
const pointer = (type: 'pointerover' | 'pointerout', pointerType = 'mouse') => {
  const event = new Event(type, { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return event;
};
const measure = (clientWidth: number, scrollWidth: number) => {
  Object.defineProperty(title(), 'clientWidth', { configurable: true, value: clientWidth });
  Object.defineProperty(title(), 'scrollWidth', { configurable: true, value: scrollWidth });
};
const enter = async (pointerType = 'mouse') => {
  await act(async () => {
    row().dispatchEvent(pointer('pointerover', pointerType));
  });
};
const leave = async () => {
  await act(async () => {
    row().dispatchEvent(pointer('pointerout'));
  });
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test('measures overflowing text on pointer entry and returns to the ellipsis on leave', async () => {
  await render();
  expect(title().className).toBe(
    'lobster-hover-marquee',
  );
  expect(title().querySelector('.lobster-hover-marquee__travel')?.textContent).toBe(
    'A conversation title that is wider than its sidebar cell',
  );
  expect(title().dataset.marquee).toBeUndefined();

  measure(180, 320);
  await enter();
  expect(title().dataset.marquee).toBe('');
  expect(title().style.getPropertyValue('--lobster-marquee-range')).toBe('140px');
  expect(title().style.getPropertyValue('--lobster-marquee-duration')).toBe('4667ms');

  await leave();
  expect(title().dataset.marquee).toBeUndefined();
  expect(title().style.getPropertyValue('--lobster-marquee-range')).toBe('');
  expect(title().style.getPropertyValue('--lobster-marquee-duration')).toBe('');
});

test('does not animate a title that is effectively fully visible', async () => {
  await render();
  measure(180, 188);
  await enter();
  expect(title().dataset.marquee).toBeUndefined();
});

test('touch pointers do not latch a hover marquee', async () => {
  await render();
  measure(180, 320);
  await enter('touch');
  expect(title().dataset.marquee).toBeUndefined();
});

test('hold starts travel without the pointer and keeps it while a row menu stays open', async () => {
  await render();
  measure(180, 320);
  await render(true);
  expect(title().dataset.marquee).toBe('');

  await enter();
  await leave();
  expect(title().dataset.marquee).toBe('');

  await render(false);
  expect(title().dataset.marquee).toBeUndefined();
});
