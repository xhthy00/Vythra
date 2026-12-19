import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { detectInputTrigger, type InputTriggerToken, triggerTokenKey } from '../../../shared/cowork/inputTrigger';
import { searchWorkspaceFiles } from '../../services/artifactWorkspace';
import type { SkillPickerAgentScope } from '../../services/skillPickerOrder';
import type { Skill } from '../../types/skill';
import {
  buildFileTriggerCandidates,
  buildMediaTriggerCandidates,
  buildSkillTriggerCandidates,
  type ComposerTriggerCandidate,
} from './composerTriggerCandidates';
import { type MediaLabel, resolveMediaMentionTrigger } from './mediaMentionUtils';

export interface ComposerTriggerMenuGroup {
  key: 'skills' | 'media' | 'files';
  items: ComposerTriggerCandidate[];
}

export interface ComposerTriggerMenuState {
  token: InputTriggerToken;
  groups: ComposerTriggerMenuGroup[];
  items: ComposerTriggerCandidate[];
  activeIndex: number;
  loading: boolean;
  loadFailed: boolean;
}

interface UseComposerTriggerMenuOptions {
  disabled: boolean;
  activeAgent?: SkillPickerAgentScope | null;
  skills: readonly Skill[];
  mediaLabels: readonly MediaLabel[];
  sessionId?: string;
  workingDirectory?: string;
  getSkillLabel: (skill: Skill) => string;
  getSkillDescription: (skill: Skill) => string;
}

const FILE_SEARCH_DEBOUNCE_MS = 120;
const MAX_SKILL_SUGGESTIONS = 10;

export function useComposerTriggerMenu(options: UseComposerTriggerMenuOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [menu, setMenu] = useState<ComposerTriggerMenuState | null>(null);
  const requestRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissedRef = useRef<string | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const close = useCallback((dismiss = false) => {
    if (dismiss) {
      setMenu(current => {
        if (current) dismissedRef.current = triggerTokenKey(current.token);
        return null;
      });
    } else {
      setMenu(null);
    }
    clearTimer();
    requestRef.current += 1;
  }, [clearTimer]);

  const sync = useCallback((value: string, caret: number, composing = false) => {
    const current = optionsRef.current;
    if (current.disabled || composing) {
      setMenu(null);
      clearTimer();
      requestRef.current += 1;
      return;
    }

    let token = detectInputTrigger(value, caret);
    let legacyMediaOnly = false;
    if (!token && current.mediaLabels.length > 0) {
      const legacy = resolveMediaMentionTrigger(value, caret);
      if (legacy && buildMediaTriggerCandidates(current.mediaLabels, legacy.filter).length > 0) {
        token = {
          trigger: '@',
          query: legacy.filter,
          start: legacy.atIndex,
          end: legacy.cursorPos,
          quoted: false,
        };
        legacyMediaOnly = true;
      }
    }
    if (!token) {
      dismissedRef.current = null;
      setMenu(null);
      clearTimer();
      requestRef.current += 1;
      return;
    }
    if (dismissedRef.current === triggerTokenKey(token)) {
      setMenu(null);
      clearTimer();
      requestRef.current += 1;
      return;
    }
    dismissedRef.current = null;
    clearTimer();
    const requestId = ++requestRef.current;

    if (token.trigger === '/') {
      const items = buildSkillTriggerCandidates(
        current.skills,
        current.activeAgent,
        token.query,
        current.getSkillLabel,
        current.getSkillDescription,
      ).slice(0, MAX_SKILL_SUGGESTIONS);
      setMenu({
        token,
        groups: items.length === 0 ? [] : [{ key: 'skills', items }],
        items,
        activeIndex: items.length === 0 ? -1 : 0,
        loading: false,
        loadFailed: false,
      });
      return;
    }

    const mediaItems = buildMediaTriggerCandidates(current.mediaLabels, token.query);
    const canSearch = !legacyMediaOnly && Boolean(current.sessionId || current.workingDirectory?.trim());
    const baseGroups: ComposerTriggerMenuGroup[] = mediaItems.length === 0
      ? []
      : [{ key: 'media', items: mediaItems }];
    setMenu({
      token,
      groups: baseGroups,
      items: mediaItems,
      activeIndex: mediaItems.length === 0 ? -1 : 0,
      loading: canSearch,
      loadFailed: false,
    });
    if (!canSearch) return;

    const searchRequest = {
      ...(current.sessionId ? { sessionId: current.sessionId } : {}),
      ...(current.workingDirectory?.trim() ? { cwd: current.workingDirectory.trim() } : {}),
      query: token.query,
    };
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void searchWorkspaceFiles(searchRequest).then(response => {
        if (requestRef.current !== requestId) return;
        const fileItems = response.success ? buildFileTriggerCandidates(response.entries) : [];
        setMenu(previous => {
          if (!previous || triggerTokenKey(previous.token) !== triggerTokenKey(token)) return previous;
          const groups: ComposerTriggerMenuGroup[] = [
            ...(mediaItems.length === 0 ? [] : [{ key: 'media' as const, items: mediaItems }]),
            ...(fileItems.length === 0 ? [] : [{ key: 'files' as const, items: fileItems }]),
          ];
          const items = groups.flatMap(group => group.items);
          const activeIndex = items.length === 0
            ? -1
            : previous.activeIndex >= 0 ? Math.min(previous.activeIndex, items.length - 1) : 0;
          return {
            ...previous,
            groups,
            items,
            activeIndex,
            loading: false,
            loadFailed: !response.success,
          };
        });
      });
    }, FILE_SEARCH_DEBOUNCE_MS);
  }, [clearTimer]);

  useEffect(() => () => {
    clearTimer();
    requestRef.current += 1;
  }, [clearTimer]);

  const setActiveIndex = useCallback((index: number) => {
    setMenu(previous => previous ? { ...previous, activeIndex: index } : previous);
  }, []);

  const move = useCallback((delta: 1 | -1) => {
    setMenu(previous => {
      if (!previous || previous.items.length === 0) return previous;
      const active = previous.activeIndex < 0 ? 0 : previous.activeIndex;
      const next = (active + delta + previous.items.length) % previous.items.length;
      return { ...previous, activeIndex: next };
    });
  }, []);

  const handleKeyDown = useCallback((
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
    composing = false,
  ): { kind: 'handled' } | { kind: 'pick'; candidate: ComposerTriggerCandidate; token: InputTriggerToken; action: 'pick' | 'drill' } | null => {
    const current = menu;
    if (!current || composing) return null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (current.items.length === 0) return null;
      event.preventDefault();
      move(event.key === 'ArrowDown' ? 1 : -1);
      return { kind: 'handled' };
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
      return { kind: 'handled' };
    }
    if ((event.key === 'Enter' || event.key === 'Tab') && (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey)) {
      if (event.key === 'Tab' && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        close(true);
        return { kind: 'handled' };
      }
      return null;
    }
    if (event.key === 'Tab' && current.activeIndex < 0) {
      close(false);
      return { kind: 'handled' };
    }
    if (event.key !== 'Enter' && event.key !== 'Tab') return null;
    if (current.activeIndex < 0 || !current.items[current.activeIndex]) return null;
    event.preventDefault();
    const candidate = current.items[current.activeIndex];
    const action = event.key === 'Tab' && candidate.kind === 'directory' ? 'drill' : 'pick';
    return { kind: 'pick', candidate, token: current.token, action };
  }, [close, menu, move]);

  return {
    menu,
    sync,
    close,
    move,
    setActiveIndex,
    handleKeyDown,
  };
}
