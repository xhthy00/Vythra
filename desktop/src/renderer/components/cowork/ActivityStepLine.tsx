import './activityProcess.css';

import { ChevronRightIcon } from '@heroicons/react/24/outline';
import React from 'react';

import ActivityGlyph, { type ActivityGlyphName } from './ActivityGlyph';
import { ActivityStepKind } from './constants';
import type { ActivityLiveDetail } from './messageDisplayUtils';

/** DSH's ChatGroupSeat / process-row glyph mapping. */
const STEP_GLYPHS: Record<ActivityStepKind, ActivityGlyphName> = {
  [ActivityStepKind.Thinking]: 'think-outline',
  [ActivityStepKind.Command]: 'api-outline',
  [ActivityStepKind.Read]: 'browse-outline',
  [ActivityStepKind.Edit]: 'edit-outline',
  [ActivityStepKind.Search]: 'search-outline',
  [ActivityStepKind.Web]: 'globe-outline',
  [ActivityStepKind.Media]: 'browse-outline',
  [ActivityStepKind.Agent]: 'agents-outline',
  [ActivityStepKind.Todo]: 'plan-outline',
  [ActivityStepKind.Schedule]: 'alarm-clock-outline',
  [ActivityStepKind.Tool]: 'sparkle',
};

const hasStepIcon = (kind: ActivityStepKind | undefined): kind is ActivityStepKind => (
  kind !== undefined
);

/**
 * One line of agent activity following DSH's DisclosureRow: a 16px leading
 * glyph swaps to a chevron on hover/focus, the secondary-tier title and
 * dot-separated summary stay on a 24px line, and the whole row toggles its
 * detail. Non-step lines (such as the turn's duration line) carry no leading
 * icon.
 */
export const ActivityStepLine: React.FC<{
  kind?: ActivityStepKind;
  label: string;
  /** Optional secondary preview beside the label (e.g. settled thought first line). */
  summary?: string | null;
  isLive?: boolean;
  hasError?: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  /** Right after the label/summary: a fold arrow. */
  trailing?: React.ReactNode;
  /** DSH's ChatGroupSeat header tier: 14px rather than the 13px step tier. */
  groupHeader?: boolean;
  className?: string;
}> = ({ kind, label, summary, isLive = false, hasError = false, isExpanded, onToggle, trailing,
  groupHeader = false, className }) => {
  const glyph = hasStepIcon(kind) ? STEP_GLYPHS[kind] : null;
  const hasSummary = Boolean(summary);
  const labelTruncateClass = hasSummary ? 'flex-shrink-0' : 'min-w-0 truncate';
  const liveClass = isLive ? 'cowork-activity-shimmer' : '';
  const lineClassName = [
    'cowork-activity-line',
    groupHeader ? 'cowork-activity-line--group' : '',
    className ?? '',
  ].filter(Boolean).join(' ');
  return (
    <button
      type="button"
      onClick={onToggle}
      className={lineClassName}
      aria-expanded={isExpanded}
      data-activity-step-kind={kind}
    >
      {glyph && (
        <span className="cowork-activity-leading" aria-hidden="true">
          <span
            className={`cowork-activity-leading-icon ${hasError ? 'text-red-500/80' : ''}`}
            data-activity-step-error={hasError ? 'true' : undefined}
          >
            <ActivityGlyph name={glyph} />
          </span>
          <ActivityGlyph name="chevron-down-outline" className="cowork-activity-leading-chevron" />
        </span>
      )}
      {/* Live and settled labels are separate elements. Toggling the shimmer
          class on one span made its text color transition from transparent,
          so every step that finished blinked for 150ms. */}
      {isLive ? (
        <span key="live" data-activity-label="live"
          className={`cowork-activity-title ${labelTruncateClass} ${liveClass}`}>
          {label}
        </span>
      ) : (
        <span key="settled" data-activity-label="settled" className={`cowork-activity-title ${labelTruncateClass}`}>
          {label}
        </span>
      )}
      {hasSummary && (
        <>
          <span className="cowork-activity-separator" aria-hidden="true" />
          <span className={`cowork-activity-summary ${liveClass}`} data-activity-step-summary>
            {summary}
          </span>
        </>
      )}
      {trailing}
    </button>
  );
};

/** Visible fold arrow inside the step button, without nesting another button. */
export const ActivityDetailDisclosure: React.FC<{ isExpanded: boolean; className?: string }> = ({
  isExpanded,
  className = '',
}) => (
  <ChevronRightIcon
    className={`h-3.5 w-3.5 flex-shrink-0 transition-transform duration-200 ${
      isExpanded ? 'rotate-90' : ''
    } ${className}`.trim()}
    aria-hidden="true"
  />
);

/**
 * Muted preview under a live step line of what it is doing right now: the
 * tail of streaming reasoning, or the latest line a command printed.
 */
export const ActivityLiveDetailLine: React.FC<{
  detail: ActivityLiveDetail;
  kind?: ActivityStepKind;
}> = ({ detail, kind }) => {
  const detailClassName = detail.kind === 'reasoning'
    ? 'cowork-activity-live-detail--reasoning'
    : 'cowork-activity-live-detail--output';
  return (
    <div
      className={`cowork-activity-live-detail ${detailClassName} ${hasStepIcon(kind) ? 'cowork-activity-live-detail--indent' : ''}`}
      aria-live="polite"
      data-activity-live-detail={detail.kind}
    >
      {detail.text}
    </div>
  );
};
