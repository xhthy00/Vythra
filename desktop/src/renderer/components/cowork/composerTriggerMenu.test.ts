// @vitest-environment happy-dom
import React, { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { formatFileMention, type InputTriggerToken, replaceInputTrigger } from '../../../shared/cowork/inputTrigger';
import { i18nService } from '../../services/i18n';
import type { Skill } from '../../types/skill';
import type { ComposerTriggerCandidate } from './composerTriggerCandidates';
import ComposerTriggerMenu from './ComposerTriggerMenu';
import { type MediaLabel, MediaMentionType } from './mediaMentionUtils';
import { useComposerTriggerMenu } from './useComposerTriggerMenu';

const skills: Skill[] = [
  {
    id: 'docx', name: 'docx', description: 'Word documents', enabled: true,
    isOfficial: false, isBuiltIn: true, updatedAt: 0, prompt: '', skillPath: '/skills/docx/SKILL.md',
    modelInvocable: true, userInvocable: true,
  },
  {
    id: 'semantic', name: 'semantic', description: 'Semantic query', enabled: true,
    isOfficial: false, isBuiltIn: true, updatedAt: 0, prompt: '', skillPath: '/skills/semantic/SKILL.md',
    modelInvocable: false, userInvocable: true,
  },
];

let container: HTMLDivElement;
let root: Root;
let testMediaLabels: MediaLabel[] = [];

function Harness() {
  const [value, setValue] = useState('');
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const triggerMenu = useComposerTriggerMenu({
    disabled: false,
    skills,
    mediaLabels: testMediaLabels,
    sessionId: 'session-1',
    getSkillLabel: skill => skill.id === 'semantic' ? '语义查询' : skill.name,
    getSkillDescription: skill => skill.description,
  });

  const choose = (
    candidate: ComposerTriggerCandidate,
    token: InputTriggerToken,
    action: 'pick' | 'drill' = 'pick',
  ) => {
    let insertion: string | undefined;
    if (candidate.kind === 'skill') {
      insertion = '';
      setSelectedSkills(previous => previous.includes(candidate.skill.id) ? previous : [...previous, candidate.skill.id]);
    } else if (candidate.kind === 'media') insertion = candidate.insertText;
    else if (candidate.kind === 'directory' && action === 'drill') {
      insertion = formatFileMention(candidate.file.relativePath, 'directory', {
        preserveQuote: token.quoted,
        drill: true,
      });
    } else {
      insertion = formatFileMention(candidate.file.relativePath, candidate.kind, { preserveQuote: token.quoted });
    }
    if (insertion === undefined) return;
    const drilling = candidate.kind === 'directory' && action === 'drill';
    const replaced = replaceInputTrigger(
      value,
      token,
      candidate.kind === 'file' || candidate.kind === 'directory'
        ? (drilling ? insertion : `${insertion} `)
        : insertion,
    );
    setValue(replaced.value);
    if (drilling) triggerMenu.sync(replaced.value, replaced.caret, false);
    else triggerMenu.close(false);
  };

  const textarea = React.createElement('textarea', {
    ref: textareaRef,
    'data-testid': 'input',
    value,
    onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      setValue(event.target.value);
      triggerMenu.sync(event.target.value, event.target.selectionStart, false);
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      const result = triggerMenu.handleKeyDown(event, false);
      if (result?.kind === 'pick') choose(result.candidate, result.token, result.action);
    },
  });
  const menu = triggerMenu.menu
    ? React.createElement(ComposerTriggerMenu, {
      menu: triggerMenu.menu,
      position: { top: 200, left: 20, height: 20 },
      onSelect: (index: number, action: 'pick' | 'drill' = 'pick') => {
        if (triggerMenu.menu?.items[index]) choose(triggerMenu.menu.items[index], triggerMenu.menu.token, action);
      },
      onHover: triggerMenu.setActiveIndex,
      onDismiss: () => triggerMenu.close(true),
    })
    : null;
  return React.createElement(
    'div',
    null,
    textarea,
    menu,
    React.createElement('div', { 'data-testid': 'selected-skills' }, selectedSkills.join(',')),
  );
}

async function typeText(text: string) {
  const textarea = container.querySelector('textarea')!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(textarea, text);
    textarea.setSelectionRange(text.length, text.length);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function press(key: string, init: KeyboardEventInit = {}) {
  const textarea = container.querySelector('textarea')!;
  await act(async () => {
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });
}

const optionTexts = () => Array.from(document.querySelectorAll('[role="option"]')).map(node => node.textContent ?? '');

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  i18nService.setLanguage('en', { persist: false });
  window.electron = { artifact: { searchWorkspaceFiles: vi.fn() } } as unknown as typeof window.electron;
  testMediaLabels = [];
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(React.createElement(Harness)));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('composer trigger menu', () => {
  test('typing / lists user-invocable skills and Enter selects the highlighted one as a chip state', async () => {
    await typeText('/');
    expect(optionTexts()).toHaveLength(2);
    expect(optionTexts()[1]).toContain('语义查询');
    await press('ArrowDown');
    await press('Enter');
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    expect(container.querySelector('[data-testid="selected-skills"]')?.textContent).toBe('semantic');
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  test('filters by localized label and Esc dismisses the menu until the query changes', async () => {
    await typeText('/语义');
    expect(optionTexts()).toHaveLength(1);
    expect(optionTexts()[0]).toContain('语义查询');
    await press('Escape');
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    await typeText('/语义q');
    expect(optionTexts()).toHaveLength(0);
    await typeText('/sem');
    expect(optionTexts()).toHaveLength(1);
  });

  test('queries workspace files after debounce, highlights files and inserts a spaced mention', async () => {
    const search = window.electron.artifact.searchWorkspaceFiles as ReturnType<typeof vi.fn>;
    search.mockResolvedValue({
      success: true,
      rootPath: '/workspace',
      entries: [
        { relativePath: 'src/app.ts', name: 'app.ts', kind: 'file' },
        { relativePath: 'src', name: 'src', kind: 'directory' },
      ],
      truncated: false,
    });
    await typeText('@app');
    expect(document.body.textContent).toContain('Searching workspace files');
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 160));
    });
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ query: 'app', sessionId: 'session-1' }));
    expect(optionTexts().some(text => text.includes('app.ts'))).toBe(true);
    await press('Enter');
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('@src/app.ts ');
  });

  test('Tab drills into a highlighted directory and loads its children', async () => {
    const search = window.electron.artifact.searchWorkspaceFiles as ReturnType<typeof vi.fn>;
    search.mockImplementation((request: { query: string }) => Promise.resolve({
      success: true,
      rootPath: '/workspace',
      entries: request.query === 'src/'
        ? [{ relativePath: 'src/app.ts', name: 'app.ts', kind: 'file' }]
        : [{ relativePath: 'src', name: 'src', kind: 'directory' }],
      truncated: false,
    }));
    await typeText('@sr');
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 160));
    });
    expect(optionTexts()[0]).toContain('src');
    await press('Tab');
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('@src/');
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 160));
    });
    expect(optionTexts()[0]).toContain('app.ts');
  });

  test('drops a slower file response after the query has changed', async () => {
    const search = window.electron.artifact.searchWorkspaceFiles as ReturnType<typeof vi.fn>;
    let resolveFirst: ((value: unknown) => void) | undefined;
    const first = new Promise(resolve => { resolveFirst = resolve; });
    search.mockImplementation((request: { query: string }) => request.query === 'a'
      ? first
      : Promise.resolve({
        success: true,
        rootPath: '/workspace',
        entries: [{ relativePath: 'src/ab.ts', name: 'ab.ts', kind: 'file' }],
        truncated: false,
      }));
    await typeText('@a');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 140)); });
    await typeText('@ab');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 140)); });
    expect(optionTexts()[0]).toContain('ab.ts');
    await act(async () => {
      resolveFirst?.({
        success: true,
        rootPath: '/workspace',
        entries: [{ relativePath: 'src/old.ts', name: 'old.ts', kind: 'file' }],
        truncated: false,
      });
      await Promise.resolve();
    });
    expect(optionTexts().some(text => text.includes('old.ts'))).toBe(false);
    expect(optionTexts()[0]).toContain('ab.ts');
  });

  test('keeps the legacy media mention completion when Chinese text is typed directly before @', async () => {
    testMediaLabels = [{
      attachment: { path: '/tmp/picture.png', name: 'picture.png', isImage: true },
      label: '图片1',
      mediaType: MediaMentionType.Image,
      index: 1,
    }];
    await act(async () => root.render(React.createElement(Harness)));
    await typeText('请看@图片');
    expect(optionTexts()).toHaveLength(1);
    expect(optionTexts()[0]).toContain('图片1');
    await press('Enter');
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('请看@图片1 ');
  });

  test('Shift+Tab closes the menu without inserting a candidate', async () => {
    await typeText('/sem');
    expect(optionTexts()).toHaveLength(1);
    await press('Tab', { shiftKey: true });
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('/sem');
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });
});
