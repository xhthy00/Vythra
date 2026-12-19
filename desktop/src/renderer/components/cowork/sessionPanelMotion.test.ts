// @vitest-environment happy-dom
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';

import type { SessionJob } from '../../../shared/dshEngine/sessionTasks';
import type { SubagentSessionSummary } from '../../types/cowork';
import { ActivityStatusIcon } from './SessionActivityStatusIcon';
import { buildSessionPanelActivityParts } from './sessionPanelActivity';
import { buildGlowTrack, createBorderGlowController, glowBeadSpecs, remapGlowDistance } from './sessionPanelGlow';
import { saveSessionPanelOrder, useSessionPanelOrder } from './sessionPanelOrder';
import { SessionPanelToggle } from './SessionPanelToggle';

vi.mock('../../services/i18n', () => ({
  i18nService: { t: (key: string) => key, getLanguage: () => 'zh' },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.replaceChildren();
});

const subagent = (status: SubagentSessionSummary['status']): SubagentSessionSummary => ({
  id: `subagent-${status}`,
  agentId: 'main',
  task: null,
  label: null,
  sessionKey: null,
  parentSessionId: 'parent',
  status,
  createdAt: 1,
  endedAt: null,
});

const job = (status: SessionJob['status']): SessionJob => ({
  id: `job-${status}`,
  label: status,
  status,
  startedAt: 1,
});

test('activity parts count only ongoing work, follow section order, and respect island opt-out', () => {
  const parts = buildSessionPanelActivityParts({
    subagents: [subagent('running'), subagent('running'), subagent('done'), subagent('error')],
    jobs: [job('running'), job('stopping'), job('completed'), job('failed'), job('killed')],
    extensions: [
      { id: 'demo', title: 'Demo', order: 50, running: 4, body: null },
      { id: 'hidden', title: 'Hidden', order: 10, running: 1, showOnIsland: false, body: null },
    ],
    order: ['demo', 'background-jobs', 'subagents'],
  });
  expect(parts.map(part => [part.id, part.count])).toEqual([
    ['demo', 4],
    ['background-jobs', 2],
    ['subagents', 2],
  ]);
  expect(parts.some(part => part.id === 'hidden')).toBe(false);
  const uncounted = buildSessionPanelActivityParts({
    extensions: [{ id: 'uncounted', title: 'Uncounted', order: 1, running: 2, uncounted: true, body: null }],
  }).find(part => part.id === 'uncounted');
  expect(uncounted?.count).toBeUndefined();
  expect(buildSessionPanelActivityParts({
    subagents: [subagent('running')],
    jobs: [job('completed')],
  }).map(part => part.id)).toEqual(['subagents', 'background-jobs']);
});

test('the glow track follows a rounded rectangle at constant speed and can be remapped', () => {
  const track = buildGlowTrack(28, 28, 6)!;
  expect(track.width).toBe(28);
  expect(track.height).toBe(28);
  expect(track.perimeter).toBeCloseTo(64 + 12 * Math.PI, 5);
  expect(track.duration).toBe(3600);
  expect(track.keyframes[track.keyframes.length - 1].offset).toBe(1);
  expect(buildGlowTrack(0, 28, 6)).toBeNull();

  const specs = glowBeadSpecs(track.perimeter, 28);
  expect(specs[specs.length - 1]?.kind).toBe('head');
  expect(specs.slice(0, -1).every(spec => spec.kind === 'tail')).toBe(true);
  expect(remapGlowDistance(track, track.perimeter / 4, track)).toBeCloseTo(track.perimeter / 4, 5);
});

test('the border glow controller mounts beads only while active', () => {
  const glow = document.createElement('span');
  const track = document.createElement('span');
  glow.append(track);
  document.body.append(glow);
  vi.spyOn(glow, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, top: 0, left: 0, right: 28, bottom: 28, width: 28, height: 28, toJSON: () => ({}),
  } as DOMRect);
  const animations: { cancel: ReturnType<typeof vi.fn> }[] = [];
  const elementPrototype = Element.prototype as unknown as { animate?: unknown };
  const animateDescriptor = Object.getOwnPropertyDescriptor(elementPrototype, 'animate');
  Object.defineProperty(elementPrototype, 'animate', {
    configurable: true,
    value: vi.fn(() => {
      const animation = {
        cancel: vi.fn(),
        currentTime: 0,
        play: vi.fn(),
        pause: vi.fn(),
        effect: { setKeyframes: vi.fn(), updateTiming: vi.fn() },
      };
      animations.push(animation);
      return animation;
    }),
  });
  const controller = createBorderGlowController(glow, track, { head: 'head', tail: 'tail' });
  try {
    controller.setActive(true, false);
    expect(track.hasAttribute('data-active')).toBe(true);
    expect(track.children.length).toBeGreaterThan(0);
    expect(track.children.length).toBe(animations.length);
    expect(track.querySelector('.head')).toBeTruthy();
    controller.setActive(false, true);
    expect(track.hasAttribute('data-active')).toBe(false);
    expect(track.children).toHaveLength(0);
    controller.dispose();
  } finally {
    if (animateDescriptor) Object.defineProperty(elementPrototype, 'animate', animateDescriptor);
    else delete elementPrototype.animate;
  }
});

test('the ongoing status glyph is a phase-anchored, two-arc loader', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(createElement(ActivityStatusIcon, { status: 'running' })));
  const loader = container.querySelector<HTMLElement>('[data-state="ongoing"]')!;
  expect(loader).toBeTruthy();
  expect(loader.querySelector('.dsh-state-dot-spinner-track')).toBeTruthy();
  expect(loader.querySelector('.dsh-state-dot-spinner-rotor')).toBeTruthy();
  expect(loader.querySelectorAll('.dsh-state-dot-spinner-clip')).toHaveLength(2);
  expect(loader.querySelectorAll('.dsh-state-dot-spinner-arc')).toHaveLength(2);
  expect(loader.style.getPropertyValue('--dsh-state-dot-phase')).toMatch(/^-[\d.]+ms$/);
  expect(loader.style.getPropertyValue('--dsh-state-dot-inset')).toBe('0.875px');
  expect(loader.style.getPropertyValue('--dsh-state-dot-stroke')).toBe('1.1666666666666667px');
  act(() => root.unmount());

  for (const status of ['attention', 'waiting', 'done', 'failed', 'canceled', 'inactive'] as const) {
    expect(renderToStaticMarkup(createElement(ActivityStatusIcon, { status })))
      .toContain(`data-activity-icon="${status}"`);
  }
});

test('the toggle becomes an activity island only while hidden and running', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const triggerRef = createRef<HTMLButtonElement>();
  const onToggle = vi.fn();
  const parts = [
    { id: 'subagents', title: '子 Agent', count: 2, order: 200 },
    { id: 'background-jobs', title: 'coworkBackgroundJobs', count: 1, order: 300 },
    { id: 'demo', title: 'Demo', count: 0, order: 400 },
  ];
  const render = (props: { visible: boolean; parts?: typeof parts }) => act(() => root.render(createElement(SessionPanelToggle, {
    visible: props.visible,
    label: props.visible ? 'coworkHideEnvironment' : 'coworkShowEnvironment',
    controls: 'panel-id',
    triggerRef,
    onToggle,
    parts: props.parts ?? parts,
  })));
  render({ visible: false });
  let button = container.querySelector<HTMLButtonElement>('[data-session-panel-toggle]')!;
  expect(button.getAttribute('data-running')).toBe('');
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.getAttribute('aria-controls')).toBeNull();
  const labelledBy = button.getAttribute('aria-labelledby')!.split(' ');
  expect(labelledBy).toHaveLength(2);
  expect(document.getElementById(labelledBy[0])?.textContent).toBe('coworkShowEnvironment');
  expect(document.getElementById(labelledBy[1])?.textContent).toContain('coworkBackgroundJobs 1');
  let glyph = button.querySelector('.session-panel-toggle-glyph');
  expect(glyph?.hasAttribute('data-collapsed')).toBe(true);
  const partNodes = [...button.querySelectorAll('.session-panel-toggle-part')];
  expect(partNodes).toHaveLength(3);
  expect(partNodes[0].hasAttribute('data-collapsed')).toBe(false);
  expect(partNodes[1].hasAttribute('data-collapsed')).toBe(false);
  expect(partNodes[2].hasAttribute('data-collapsed')).toBe(true);
  expect(partNodes[0].querySelector('.session-panel-toggle-title')?.hasAttribute('data-collapsed')).toBe(true);
  expect(button.querySelector('.session-panel-toggle-count > span')?.textContent).toBe('2');
  act(() => button.click());
  expect(onToggle).toHaveBeenCalledOnce();

  render({ visible: true });
  button = container.querySelector<HTMLButtonElement>('[data-session-panel-toggle]')!;
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(button.getAttribute('data-running')).toBe('');
  expect(button.getAttribute('aria-controls')).toBe('panel-id');
  expect(button.getAttribute('aria-labelledby')?.includes(' ')).toBe(false);
  glyph = button.querySelector('.session-panel-toggle-glyph');
  expect(glyph?.hasAttribute('data-collapsed')).toBe(false);
  expect([...button.querySelectorAll('.session-panel-toggle-part')].every(part => part.hasAttribute('data-collapsed'))).toBe(true);

  render({ visible: false, parts: parts.map(part => part.id === 'subagents' ? { ...part, count: 3 } : part) });
  button = container.querySelector<HTMLButtonElement>('[data-session-panel-toggle]')!;
  expect(button.querySelector('.session-panel-toggle-count > span')?.textContent).toBe('3');

  render({ visible: false, parts: parts.map(part => ({ ...part, count: 0 })) });
  button = container.querySelector<HTMLButtonElement>('[data-session-panel-toggle]')!;
  expect(button.hasAttribute('data-running')).toBe(false);
  expect(button.querySelector('.session-panel-toggle-glyph')?.hasAttribute('data-collapsed')).toBe(false);
  act(() => root.unmount());
});

test('the border glow keeps running while the panel is open', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const animateDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value: vi.fn(() => ({
      cancel: vi.fn(),
      currentTime: 0,
      play: vi.fn(),
      pause: vi.fn(),
      effect: { setKeyframes: vi.fn(), updateTiming: vi.fn() },
    })),
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, top: 0, left: 0, right: 28, bottom: 28, width: 28, height: 28, toJSON: () => ({}),
  } as DOMRect);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const triggerRef = createRef<HTMLButtonElement>();
  try {
    act(() => root.render(createElement(SessionPanelToggle, {
      visible: true,
      label: 'coworkHideEnvironment',
      controls: 'panel-id',
      triggerRef,
      onToggle: vi.fn(),
      parts: [{ id: 'subagents', title: '子 Agent', count: 1, order: 200 }],
    })));
    const button = container.querySelector<HTMLButtonElement>('[data-session-panel-toggle]')!;
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('data-running')).toBe('');
    expect(button.querySelector('.session-panel-toggle-glyph')?.hasAttribute('data-collapsed')).toBe(false);
    expect([...button.querySelectorAll('.session-panel-toggle-part')].every(part => part.hasAttribute('data-collapsed'))).toBe(true);
    const track = button.querySelector('.session-panel-toggle-track')!;
    expect(track.hasAttribute('data-active')).toBe(true);
    expect(track.children.length).toBeGreaterThan(0);
  } finally {
    act(() => root.unmount());
    if (animateDescriptor) Object.defineProperty(Element.prototype, 'animate', animateDescriptor);
    else delete (Element.prototype as unknown as { animate?: unknown }).animate;
  }
});

test('the saved section order wakes the activity island and panel participants', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  function View() {
    return createElement('span', { 'data-order': useSessionPanelOrder().join(',') });
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(createElement(View)));
  expect(container.firstElementChild?.getAttribute('data-order')).toBe('');
  act(() => saveSessionPanelOrder(['background-jobs', 'subagents']));
  expect(container.firstElementChild?.getAttribute('data-order')).toBe('background-jobs,subagents');
  act(() => root.unmount());
});
