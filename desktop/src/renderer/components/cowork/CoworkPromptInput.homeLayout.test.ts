import fs from 'node:fs';
import path from 'node:path';
import { configureStore } from '@reduxjs/toolkit';
import { AgentSource } from '@shared/agent/constants';
import { AuthSessionStatus } from '@shared/auth/constants';
import {
  MediaPreferenceMode,
  type MediaSelection,
  resolveMediaPreferences,
} from '@shared/media/defaultPolicy';
import { ProviderName } from '@shared/providers';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { describe, expect, test, vi } from 'vitest';

import { i18nService } from '../../services/i18n';
import { store as applicationStore } from '../../store';
import coworkReducer from '../../store/slices/coworkSlice';
import { type Model, ServerModelLoadStatus } from '../../store/slices/modelSlice';
import type { Agent } from '../../types/agent';
import { type CoworkContextUsage, type CoworkSession, CoworkSessionStatusValue } from '../../types/cowork';
import ContextUsageIndicator, { ContextUsageIndicatorVariant } from './ContextUsageIndicator';
import CoworkPromptInput from './CoworkPromptInput';

vi.hoisted(() => {
  vi.stubGlobal('navigator', { platform: 'MacIntel' });
  vi.stubGlobal('window', {
    dispatchEvent: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    electron: {},
  });
});
vi.mock('../../services/agent', () => ({ agentService: { updateAgent: vi.fn() } }));
vi.mock('../../services/cowork', () => ({
  coworkService: {
    selectSessionModelPreset: vi.fn(),
    patchSession: vi.fn(),
    refreshContextUsage: vi.fn(),
  },
}));
vi.mock('../../services/useMediaPreferences', () => ({ useMediaPreferences: vi.fn() }));
vi.mock('../../services/logReporter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/logReporter')>()),
  reportYdAnalyzer: vi.fn(),
}));
vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return {
    ...react,
    useLayoutEffect: react.useEffect,
    default: { ...react, useLayoutEffect: react.useEffect },
  };
});

const customModel: Model = {
  id: 'gpt-test',
  name: 'Custom',
  providerKey: ProviderName.OpenAI,
};
const webAgent: Agent = {
  id: 'web-dev',
  name: '网站开发',
  model: 'openai/gpt-test',
  thinkingLevel: '',
  description: '前端与全栈开发助手',
  systemPrompt: '',
  identity: '',
  workingDirectory: '/Users/dev/ai-toolbox',
  icon: '',
  skillIds: [],
  subagentAllowAgentIds: [],
  enabled: true,
  pinned: false,
  isDefault: false,
  source: AgentSource.Custom,
  presetId: '',
  createdAt: 1,
  updatedAt: 1,
};
const activeSession: CoworkSession = {
  id: 'session-1',
  title: 'Active chat',
  agentId: webAgent.id,
  modelOverride: 'openai/gpt-test',
  modelPresetId: null,
  claudeSessionId: null,
  scheduledTaskId: null,
  status: CoworkSessionStatusValue.Completed,
  pinned: false,
  cwd: '/Users/dev/ai-toolbox',
  systemPrompt: '',
  executionMode: 'local',
  activeSkillIds: [],
  messages: [{ id: 'm1', type: 'user', content: 'Hi', timestamp: 1 }],
  messagesOffset: 0,
  totalMessages: 1,
  createdAt: 1,
  updatedAt: 1,
};

function renderPrompt(options: {
  session?: CoworkSession | null;
  showFolderSelector?: boolean;
  showAgentSelector?: boolean;
  showReadOnlyContext?: boolean;
  readOnlyContextTrailingText?: string;
  contextUsageControl?: React.ReactNode;
  narrow?: boolean;
  mediaSelection?: MediaSelection;
} = {}) {
  const base = applicationStore.getState();
  const draftKey = options.session?.id ?? '__home__';
  const ownerAccountKey = 'user:test';
  const initialState = {
    ...base,
    auth: {
      ...base.auth,
      isLoggedIn: true,
      isLoading: false,
      ownerAccountKey,
      sessionStatus: AuthSessionStatus.Authenticated,
    },
    agent: {
      ...base.agent,
      currentAgentId: webAgent.id,
      agents: [webAgent],
    },
    model: {
      ...base.model,
      availableModels: [customModel],
      defaultSelectedModel: customModel,
      selectedModelByAgent: {},
      serverModelLoadStatus: ServerModelLoadStatus.Ready,
    },
    cowork: {
      ...base.cowork,
      currentSession: options.session ?? null,
      currentSessionId: options.session?.id ?? null,
      mediaModelsOwnerAccountKey: ownerAccountKey,
      mediaModels: {
        image: [{ modelId: 'banana-2', displayName: 'Nano Banana 2', mediaType: 'image' as const }],
        video: [],
      },
      mediaSelection: options.mediaSelection ? { [draftKey]: options.mediaSelection } : {},
    },
  };
  const store = configureStore({
    reducer: (state = initialState, action) => ({
      ...state,
      cowork: coworkReducer(state.cowork, action),
    }),
  });
  return renderToStaticMarkup(
    React.createElement(Provider, {
      store,
      children: React.createElement(CoworkPromptInput, {
        sessionId: options.session?.id,
        size: 'large',
        workingDirectory: webAgent.workingDirectory,
        showFolderSelector: options.showFolderSelector ?? !options.session,
        showModelSelector: true,
        showAgentSelector: options.showAgentSelector ?? !options.session,
        showReadOnlyContext: options.showReadOnlyContext ?? Boolean(options.session),
        readOnlyContextTrailingText: options.readOnlyContextTrailingText,
        contextUsageControl: options.contextUsageControl,
        narrow: options.narrow ?? false,
        onSubmit: vi.fn(),
      }),
    }),
  );
}

describe('CoworkPromptInput home layout', () => {
  test('keeps the DSH home headline-to-workspace-row cluster gap', () => {
    const view = fs.readFileSync(path.join(__dirname, 'CoworkView.tsx'), 'utf8');
    // DSH's hero stack: 12px under the headline + 8px stack gap + 4px row
    // margin-top. The prompt then sits 8px under the workspace row.
    expect(view).toContain('mt-auto mb-3 shrink-0 px-4 text-center [container-type:inline-size]');
  });

  test('puts folder and agent in a context row above the DSH-style home card and keeps permission inside the card', () => {
    const html = renderPrompt();
    const trayIndex = html.indexOf('data-prompt-context-tray');
    const cardIndex = html.indexOf('data-onboarding-target="home-prompt"');
    const permissionAria = `aria-label="${i18nService.t('coworkPermissionModeLabel')}:`;
    const permissionIndex = html.indexOf(permissionAria);

    expect(trayIndex).toBeGreaterThan(-1);
    expect(cardIndex).toBeGreaterThan(trayIndex);
    expect(permissionIndex).toBeGreaterThan(cardIndex);
    // DSH's hero puts the workspace row above the panel; the card owns the
    // 28px radius and elevation, with no filled outer top-cap.
    expect(html).toContain('flex flex-col gap-2 rounded-[28px]');
    // DSH's hero rows: the workspace row is inset 20/16px, 2px between chips,
    // and 4px below the 8px composer-stack gap.
    expect(html).toContain('mt-1 flex h-7 items-center gap-0.5 pl-5 pr-4');
    expect(html).toContain('h-3.5 w-3.5 shrink-0 text-[color:var(--composer-caption)]');
    expect(html).toContain('opacity="0.16"');
    expect(html).toContain('cowork-composer-card');
    expect(html).not.toContain('rounded-[23px]');
    expect(html).not.toContain('bg-surface-raised shadow-composer');
    expect(html).not.toContain('bg-black/[0.035]');
    expect(html).not.toContain('-mt-6');
    // Folder and agent appear in the top-cap strip before the nested white card.
    expect(html.slice(trayIndex, cardIndex)).toContain('ai-toolbox');
    expect(html.slice(trayIndex, cardIndex)).toContain('网站开发');
    // Standalone magic wand, custom media pill, and redundant Deep Research mode toggle are absent.
    expect(html).not.toContain(`aria-label="${i18nService.t('mediaGenerationMenuItem')}"`);
    expect(html).not.toContain('data-custom-media-pill');
    expect(html).not.toContain('data-deep-research-toggle');
  });

  test('provides localized Manus-style home headline in zh and en', () => {
    for (const language of ['zh', 'en'] as const) {
      i18nService.setLanguage(language, { persist: false });
      expect(i18nService.t('coworkHomeHeadline')).not.toBe('coworkHomeHeadline');
    }
    i18nService.setLanguage('zh', { persist: false });
  });

  test('hides media generation even with a previously selected model', () => {
    const selection = resolveMediaPreferences({
      schemaVersion: 1,
      revision: 2,
      image: { mode: MediaPreferenceMode.Selected, modelId: 'banana-2', modelName: 'Nano Banana 2' },
      video: { mode: MediaPreferenceMode.Inherit },
    });
    for (const html of [
      renderPrompt({ mediaSelection: selection }),
      renderPrompt({ session: activeSession, mediaSelection: selection }),
      renderPrompt({ narrow: true, mediaSelection: selection }),
    ]) {
      expect(html).not.toContain('data-custom-media-pill');
      expect(html).not.toContain('Nano Banana 2');
      expect(html).not.toContain(i18nService.t('mediaGenerationMenuItem'));
    }
  });

  test('allows the right toolbar group and model selector trigger to shrink on narrow widths', () => {
    const selection = resolveMediaPreferences({
      schemaVersion: 1,
      revision: 2,
      image: { mode: MediaPreferenceMode.Selected, modelId: 'banana-2', modelName: 'Nano Banana 2' },
      video: { mode: MediaPreferenceMode.Inherit },
    });
    for (const html of [
      renderPrompt({ mediaSelection: selection }),
      renderPrompt({ session: activeSession, mediaSelection: selection }),
    ]) {
      // ModelSelector root wraps the trigger with w-fit min-w-0 max-w-full so
      // flex shrinking truncates the model label instead of overlapping left controls.
      expect(html).toContain('w-fit min-w-0 max-w-full');
      expect(html).not.toContain('flex shrink-0 items-center gap-2');
      expect(html).not.toContain('flex shrink-0 items-center gap-1');
    }
  });

  test('keeps permission inside the card in active sessions without a standalone magic wand', () => {
    const html = renderPrompt({ session: activeSession });
    const permissionAria = `aria-label="${i18nService.t('coworkPermissionModeLabel')}:`;
    expect(html).not.toContain('data-prompt-context-tray');
    expect(html).toContain(permissionAria);
    expect(html).not.toContain(`aria-label="${i18nService.t('mediaGenerationMenuItem')}"`);
  });

  test('keeps desktop companion narrow composer single-row with tray inside the card', () => {
    const html = renderPrompt({ narrow: true, showFolderSelector: false });
    const trayIndex = html.indexOf('data-prompt-context-tray');
    const cardIndex = html.indexOf('data-onboarding-target="home-prompt"');
    expect(cardIndex).toBeGreaterThan(-1);
    expect(trayIndex).toBeGreaterThan(cardIndex);
    expect(html).not.toContain('data-custom-media-pill');
  });

  test('renders centered disclaimer below the active-session composer without folder, agent, or telemetry bar', () => {
    const disclaimer = i18nService.t('aiGeneratedDisclaimer');
    const html = renderPrompt({
      session: activeSession,
      readOnlyContextTrailingText: disclaimer,
    });
    const footerStart = html.indexOf('data-session-footer-row="true"');
    expect(footerStart).toBeGreaterThan(-1);
    const footerHtml = html.slice(footerStart);
    expect(footerHtml).toContain('mt-1.5 flex min-h-4 items-center justify-center px-4');
    expect(footerHtml).toContain(`text-[length:var(--composer-meta-size)] leading-[var(--composer-meta-leading)] text-muted opacity-85">${disclaimer}</span>`);
    expect(footerHtml).not.toContain('ai-toolbox');
    expect(footerHtml).not.toContain('网站开发');
    expect(footerHtml).not.toContain('data-session-telemetry-bar="true"');
  });

  test('renders inline context occupancy pill inside the composer toolbar alongside the centered footer disclaimer', () => {
    const disclaimer = i18nService.t('aiGeneratedDisclaimer');
    const usage: CoworkContextUsage = {
      sessionId: activeSession.id,
      usedTokens: 24_000,
      contextTokens: 200_000,
      percent: 12,
      tokenUsage: {
        uncachedInputTokens: 2_000,
        cacheReadTokens: 98_000,
        cacheWriteTokens: 0,
        outputTokens: 2_410,
      },
      sessionStats: {
        turns: 2,
        steps: 3,
        llmMs: 12_000,
        toolMs: 1_500,
        ttftMs: 1_800,
        ttftSteps: 3,
        decodeMs: 10_000,
        decodeTokens: 2_410,
      },
      status: 'normal',
      updatedAt: 1,
    };
    const html = renderPrompt({
      session: activeSession,
      readOnlyContextTrailingText: disclaimer,
      contextUsageControl: React.createElement(ContextUsageIndicator, {
        sessionId: activeSession.id,
        usage,
        variant: ContextUsageIndicatorVariant.Inline,
      }),
    });
    const footerStart = html.indexOf('data-session-footer-row="true"');
    expect(footerStart).toBeGreaterThan(-1);
    const composerHtml = html.slice(0, footerStart);
    const footerHtml = html.slice(footerStart);
    expect(composerHtml).toContain('12%');
    expect(footerHtml).toContain(disclaimer);
    expect(footerHtml).not.toContain('12%');
    expect(footerHtml).not.toContain('241 tok/s');
    expect(footerHtml).not.toContain('ai-toolbox');
    expect(footerHtml).not.toContain('网站开发');
  });

  test('uses the DSH composer type scale for the draft, toolbar and footer', () => {
    const sessionHtml = renderPrompt({
      session: activeSession,
      readOnlyContextTrailingText: i18nService.t('aiGeneratedDisclaimer'),
    });

    // Draft: 14px / 24px at the default UI type preference, one-line docked floor.
    expect(sessionHtml).toContain('text-[length:var(--composer-body-size)] leading-[var(--composer-body-leading)]');
    expect(sessionHtml).toMatch(/<textarea[^>]*rows="1"/);
    expect(sessionHtml).not.toContain('lobster-text-promptLarge');
    // Toolbar chips: 13px / 20px; footer caption: 12px / 20px.
    expect(sessionHtml).toContain('text-[length:var(--composer-secondary-size,13px)]');
    expect(sessionHtml).toContain('text-[length:var(--composer-meta-size)] leading-[var(--composer-meta-leading)]');
    // DSH input surface: 28px panel, caption placeholder and soft elevation.
    for (const html of [renderPrompt(), sessionHtml]) {
      expect(html).toContain('cowork-composer-card');
      expect(html).toContain('text-[color:var(--composer-ink)]');
      expect(html).toContain('placeholder:text-[color:var(--composer-caption)]');
      expect(html).not.toContain('shadow-composer');
    }
  });

  test('hides the voice input entry while the voice input feature is disabled', () => {
    const voiceLabel = i18nService.t('voiceInput');
    for (const html of [
      renderPrompt(),
      renderPrompt({ session: activeSession }),
      renderPrompt({ narrow: true, showFolderSelector: false }),
    ]) {
      expect(html).not.toContain(`aria-label="${voiceLabel}"`);
      expect(html).not.toContain(`title="${voiceLabel}"`);
    }
  });
});
