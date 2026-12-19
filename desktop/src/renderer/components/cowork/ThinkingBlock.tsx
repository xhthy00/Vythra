import React, { useEffect, useRef, useState } from 'react';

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
  mapDisplayText?: (value: string) => string;
  /**
   * 'default' renders the standalone thought row; 'row' the thought's own line
   * among a run's steps, opening onto the reasoning text. Both share DSH's
   * reasoning disclosure appearance.
   */
  variant?: 'default' | ActivityEntryVariant;
  /** Whether the row reads as the step running right now; defaults to the thought still streaming. */
  isLive?: boolean;
}> = ({ message, mapDisplayText, variant = 'default', isLive }) => {
  const isCurrentlyStreaming = Boolean(message.metadata?.isStreaming);
  const isRowVariant = variant === ActivityEntryVariant.Row;
  const [isExpanded, setIsExpanded] = useState(
    isRowVariant ? false : isCurrentlyStreaming,
  );
  const wasStreamingRef = useRef(isCurrentlyStreaming);
  const displayContent = mapDisplayText ? mapDisplayText(message.content) : message.content;
  const isRowLive = isLive ?? isCurrentlyStreaming;
  const summary = isExpanded
    ? null
    : isRowLive
      ? getThinkingLiveSummary(displayContent)
      : getThinkingFirstLineSummary(displayContent);
  const handleToggleExpanded = () => {
    const nextExpanded = !isExpanded;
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
          <MarkdownContent
            content={displayContent}
            className="cowork-assistant-markdown cowork-activity-reasoning-markdown"
            isStreaming={isCurrentlyStreaming}
          />
        </div>
      )}
    </div>
  );
};

export default ThinkingBlock;
