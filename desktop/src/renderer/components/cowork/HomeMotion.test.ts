// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import HomeMotion from './HomeMotion';
import { createHomeMotionRenderer } from './homeMotionRenderer';

vi.mock('./homeMotionRenderer', () => ({ createHomeMotionRenderer: vi.fn() }));

let home: HTMLDivElement;
let root: Root;
let media: MediaQueryList;
let images: HTMLImageElement[];
const paint = vi.fn();
const clear = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  media = window.matchMedia('(prefers-reduced-motion: reduce)');
  vi.spyOn(window, 'matchMedia').mockReturnValue(media);
  images = [];
  vi.stubGlobal(
    'Image',
    class {
      constructor() {
        const image = document.createElement('img');
        images.push(image);
        return image;
      }
    },
  );
  vi.mocked(createHomeMotionRenderer).mockReturnValue({ paint, clear });
  home = document.createElement('div');
  document.body.append(home);
  root = createRoot(home);
  act(() => root.render(createElement(HomeMotion)));
  Object.defineProperties(home.querySelector('canvas')!, {
    clientWidth: { value: 1000 },
    clientHeight: { value: 740 },
  });
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test('keeps controls, composer padding, selected text and non-primary clicks inert', () => {
  const panel = document.createElement('div');
  panel.innerHTML =
    '<button><span>tool</span></button><div data-composer-card><i></i></div><textarea></textarea><div role="dialog"></div><p>Vythra</p>';
  home.append(panel);
  for (const control of panel.querySelectorAll<HTMLElement>('span,i,textarea,[role=dialog]'))
    control.click();
  home.dispatchEvent(new MouseEvent('click', { button: 2 }));
  const selection = window.getSelection()!;
  selection.selectAllChildren(panel.querySelector('p')!);
  home.click();
  expect(images).toHaveLength(0);
  selection.removeAllRanges();
  home.click();
  expect(images).toHaveLength(1);
});

test('loads once and alternates 5.7-second dot and code runs without restarting', () => {
  home.click();
  home.click();
  expect(images).toHaveLength(1);
  images[0].dispatchEvent(new Event('load'));
  expect(paint).toHaveBeenCalledWith(0, 'dots');
  vi.advanceTimersByTime(3000);
  expect(paint.mock.calls.length).toBeLessThanOrEqual(73);
  home.click();
  vi.advanceTimersByTime(2650);
  expect(clear).not.toHaveBeenCalled();
  vi.advanceTimersByTime(100);
  expect(clear).toHaveBeenCalledOnce();
  home.click();
  expect(paint).toHaveBeenLastCalledWith(0, 'code');
  expect(images).toHaveLength(1);
});

test('respects reduced motion before playback and stops an active run on change', () => {
  Object.defineProperty(media, 'matches', { value: true, configurable: true });
  home.click();
  expect(images).toHaveLength(0);
  Object.defineProperty(media, 'matches', { value: false });
  home.click();
  images[0].dispatchEvent(new Event('load'));
  Object.defineProperty(media, 'matches', { value: true });
  media.dispatchEvent(new Event('change'));
  expect(clear).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(1000);
  expect(paint).toHaveBeenCalledOnce();
});

test('does not start a late atlas load after navigating away', () => {
  home.click();
  act(() => root.render(null));
  images[0].dispatchEvent(new Event('load'));
  home.click();
  expect(createHomeMotionRenderer).not.toHaveBeenCalled();
  expect(images).toHaveLength(1);
});

test('suspends hidden playback and clears an expired run before the next click', () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  home.click();
  expect(images).toHaveLength(0);
  hidden.mockReturnValue(false);
  home.click();
  images[0].dispatchEvent(new Event('load'));
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(6000);
  expect(paint).toHaveBeenCalledOnce();
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(clear).toHaveBeenCalledOnce();
  home.click();
  expect(paint).toHaveBeenLastCalledWith(0, 'code');
});

test('releases active playback on unmount without consuming home clicks', () => {
  const bubble = vi.fn();
  document.body.addEventListener('click', bubble, { once: true });
  home.click();
  expect(bubble).toHaveBeenCalledOnce();
  images[0].dispatchEvent(new Event('load'));
  act(() => root.render(null));
  vi.advanceTimersByTime(1000);
  expect(paint).toHaveBeenCalledOnce();
  expect(clear).toHaveBeenCalledOnce();
});
