import React, { useCallback, useEffect, useRef, useState } from 'react';

import { DSH_TRANSLATION_PREFERENCES_CHANGED } from '../../../shared/dshEngine/auxiliarySettings';
import { configService, ConfigServiceEvent } from '../../services/config';
import { i18nService } from '../../services/i18n';
import type { CoworkMessage } from '../../types/cowork';
import MarkdownContent from '../MarkdownContent';
import { ActivityStepLine } from './ActivityStepLine';
import { ActivityEntryVariant, ActivityStepKind } from './constants';
import {
  bucketLength,
  getMessageLineCount,
  reportConversationBlockAction,
} from './conversationAnalytics';
import { getThinkingFirstLineSummary, getThinkingLiveSummary } from './messageDisplayUtils';

/**
 * One assistant reasoning disclosure. The collapsed row follows DSH's
 * ReasoningRow: the activity glyph and 13px title sit on a single 24px line,
 * followed by a dot and the first line preview. Opening reveals compact
 * Markdown indented to the title edge, not a bordered card or a nested scroll
 * area; the conversation scrolls as a whole, like DSH.
 */
const ThinkingBlock: React.FC<{
  message: CoworkMessage;
  sessionId?: string;
  mapDisplayText?: (value: string) => string;
  /**
   * 'default' renders the standalone thought row; 'row' the thought's own line
   * among a run's steps, opening onto the reasoning text. Both share DSH's
   * reasoning disclosure appearance.
   */
  variant?: 'default' | ActivityEntryVariant;
  /** Whether the row reads as the step running right now; defaults to the thought still streaming. */
  isLive?: boolean;
}> = ({ message, sessionId, mapDisplayText, variant = 'default', isLive }) => {
  const isCurrentlyStreaming = Boolean(message.metadata?.isStreaming);
  const isRowVariant = variant === ActivityEntryVariant.Row;
  const [isExpanded, setIsExpanded] = useState(
    isRowVariant ? false : isCurrentlyStreaming,
  );
  const wasStreamingRef = useRef(isCurrentlyStreaming);
  const displayContent = mapDisplayText ? mapDisplayText(message.content) : message.content;
  const [translation, setTranslation] = useState<{ source: string; text: string; checkpoint: string } | null>(null);
  const [translationEnabled, setTranslationEnabled] = useState(false);
  const [showTranslation, setShowTranslation] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translationFailed, setTranslationFailed] = useState(false);
  const [translateOnExpand, setTranslateOnExpand] = useState(() => configService.getConfig().reasoningTranslationOnExpand === true);
  const translationRequest = useRef<{ id: string; source: string } | null>(null);
  const canTranslate = Boolean(sessionId && message.content.trim());
  // Only advance a streaming request at paragraph boundaries or after a long
  // tail grows substantially. The host decides exactly which fragments are complete.
  const paragraphEnd = isCurrentlyStreaming ? lastParagraphBoundary(message.content) : 0;
  const checkpoint = isCurrentlyStreaming ? `${paragraphEnd}:${Math.floor((message.content.length - paragraphEnd) / 2048)}` : `done:${message.content.length}`;
  const currentTranslation = translation && message.content.startsWith(translation.source) ? translation : null;
  const cancelTranslation = useCallback(() => {
    const request = translationRequest.current;
    translationRequest.current = null;
    if (sessionId && request) void window.electron?.cowork?.cancelReasoningTranslation?.(sessionId, request.id).catch(() => {});
  }, [sessionId]);
  useEffect(() => {
    const reset = () => {
      cancelTranslation();
      setTranslation(null);
      setTranslationFailed(false);
      setTranslating(false);
    };
    reset();
    const unsubscribe = i18nService.subscribe(reset);
    window.addEventListener(DSH_TRANSLATION_PREFERENCES_CHANGED, reset);
    return () => {
      cancelTranslation();
      unsubscribe();
      window.removeEventListener(DSH_TRANSLATION_PREFERENCES_CHANGED, reset);
    };
  }, [cancelTranslation, message.id]);

  useEffect(() => {
    if (translationRequest.current && !message.content.startsWith(translationRequest.current.source)) {
      cancelTranslation();
      setTranslating(false);
    }
    if (translation && !currentTranslation) {
      setTranslation(null);
      setTranslationFailed(false);
    }
  }, [cancelTranslation, currentTranslation, message.content, translation]);

  useEffect(() => {
    const sync = () => setTranslateOnExpand(configService.getConfig().reasoningTranslationOnExpand === true);
    window.addEventListener(ConfigServiceEvent.Updated, sync);
    return () => window.removeEventListener(ConfigServiceEvent.Updated, sync);
  }, []);

  const translate = useCallback(async () => {
    if (!sessionId || translationRequest.current) return;
    const request = { id: crypto.randomUUID(), source: message.content };
    translationRequest.current = request;
    setTranslating(true);
    setTranslationFailed(false);
    try {
      const translated = await window.electron?.cowork?.translateReasoning?.(
        sessionId, message.id, i18nService.getLanguage(), request.id, request.source.length,
      );
      if (translationRequest.current !== request) return;
      if (!translated) { setTranslationFailed(true); return; }
      setTranslation({ source: request.source, text: translated, checkpoint });
    } catch {
      if (translationRequest.current === request) setTranslationFailed(true);
    } finally {
      if (translationRequest.current === request) {
        translationRequest.current = null;
        setTranslating(false);
      }
    }
  }, [checkpoint, message.content, message.id, sessionId]);

  useEffect(() => {
    if (!(translateOnExpand || translationEnabled) || !isExpanded || !canTranslate || translationFailed || translating
      || checkpoint === '0:0' || currentTranslation?.checkpoint === checkpoint) return;
    if (!translationEnabled && !currentTranslation) setShowTranslation(true);
    void translate();
  }, [canTranslate, checkpoint, currentTranslation, isExpanded, translate, translateOnExpand, translating, translationEnabled, translationFailed]);
  useEffect(() => {
    if (isExpanded) return;
    cancelTranslation();
    setTranslating(false);
  }, [cancelTranslation, isExpanded]);

  const handleTranslation = () => {
    if (currentTranslation && !translationFailed) {
      setShowTranslation(value => !value);
      return;
    }
    setTranslationEnabled(true);
    setShowTranslation(true);
    if (checkpoint !== '0:0') void translate();
  };
  const isRowLive = isLive ?? isCurrentlyStreaming;
  const summary = isExpanded
    ? null
    : isRowLive
      ? getThinkingLiveSummary(displayContent)
      : getThinkingFirstLineSummary(displayContent);
  const handleToggleExpanded = () => {
    const nextExpanded = !isExpanded;
    if (!nextExpanded) { cancelTranslation(); setTranslating(false); }
    reportConversationBlockAction({
      actionType: nextExpanded ? 'thinking_expand' : 'thinking_collapse',
      blockType: 'thinking',
      params: {
        isStreaming: isCurrentlyStreaming,
        thinkingLength: displayContent.length,
        thinkingLengthBucket: bucketLength(displayContent.length),
        thinkingLineCount: getMessageLineCount(displayContent),
      },
    });
    setIsExpanded(nextExpanded);
  };

  useEffect(() => {
    if (variant !== 'default') return;
    if (isCurrentlyStreaming) {
      setIsExpanded(true);
    } else {
      setIsExpanded(false);
    }
  }, [isCurrentlyStreaming, variant]);

  // A thought opened while it streams folds itself away once it closes, so
  // the reasoning does not linger above the work that follows.
  useEffect(() => {
    if (isRowVariant && wasStreamingRef.current && !isCurrentlyStreaming) {
      setIsExpanded(false);
    }
    wasStreamingRef.current = isCurrentlyStreaming;
  }, [isCurrentlyStreaming, isRowVariant]);

  return (
    <div
      className="cowork-activity-reasoning"
      data-activity-reasoning
      data-activity-variant={variant}
      data-expanded={isExpanded ? 'true' : undefined}
    >
      <ActivityStepLine
        kind={ActivityStepKind.Thinking}
        label={i18nService.t('coworkActivityThoughtProcess')}
        summary={summary}
        isLive={isRowLive}
        isExpanded={isExpanded}
        onToggle={handleToggleExpanded}
      />
      {isExpanded && (
        <div className="cowork-activity-reasoning-body">
          {canTranslate && (
            <div className="mb-1.5 flex items-center gap-2 text-xs">
              <button type="button" className="text-muted underline hover:text-foreground disabled:opacity-50"
                disabled={translating && !currentTranslation} onClick={handleTranslation}>
                {i18nService.t(translationFailed ? 'retry' : showTranslation && currentTranslation ? 'auxiliaryShowOriginal' : 'auxiliaryTranslate')}
              </button>
              {translating && <span role="status">{i18nService.t('auxiliaryTranslating')}</span>}
              {translationFailed && <span role="status">{i18nService.t('auxiliaryTranslationFailed')}</span>}
            </div>
          )}
          <MarkdownContent
            content={showTranslation && currentTranslation && !translationFailed
              ? displayTranslation(currentTranslation.text + message.content.slice(currentTranslation.source.length), mapDisplayText)
              : displayContent}
            className="cowork-assistant-markdown cowork-activity-reasoning-markdown"
            isStreaming={isCurrentlyStreaming}
          />
        </div>
      )}
    </div>
  );
};

function displayTranslation(text: string, mapDisplayText?: (value: string) => string) {
  return mapDisplayText ? mapDisplayText(text) : text;
}

function lastParagraphBoundary(text: string) {
  const separators = /\r?\n(?:[\t ]*\r?\n)+/g;
  let end = 0;
  while (separators.exec(text)) end = separators.lastIndex;
  return end;
}

export default ThinkingBlock;
