import React, { useMemo, useRef, useState } from 'react';

import { i18nService } from '../../services/i18n';
import { ActivityDetailDisclosure, ActivityStepLine } from './ActivityStepLine';
import { ActivityStepKind } from './constants';
import { bucketCount, reportConversationBlockAction } from './conversationAnalytics';
import {
  type ActivityChunkEntry,
  getActivityGroupHeaderLabel,
  getActivityGroupStepKind,
  getActivityGroupSummary,
  getActivityStepKind,
  getConsolidatedItemKey,
  getLiveActivityWindow,
  isActivityItemLive,
  shouldFoldActivityGroup,
} from './messageDisplayUtils';
import { useProcessScroll } from './useProcessScroll';

/**
 * One run of consecutive agent work items (tool calls, thinking) between
 * pieces of reply text, aligned with DSH's ChatGroupSeat presentation. While
 * the turn runs, its tail run adds each step on its own line as it happens,
 * keeping only the latest few on screen behind a single "显示更早的 N 步" line.
 * A finished run with multiple tool steps folds into a single summary line
 * ("运行了 3 个命令、读取了 2 个文件") that expands flush-left without tree
 * indentation, so thoughts and tool rows keep the same visual hierarchy; a run
 * with only thinking or a single tool step renders directly without a wrapper.
 */
const ActivityGroupBlock: React.FC<{
  entries: ActivityChunkEntry[];
  /** The running turn's tail run: its latest steps stay on their own lines. */
  isLiveRun?: boolean;
  /** The tail's streaming text stopped growing, so its step no longer reads as live. */
  isTailStalled?: boolean;
  renderEntry: (entry: ActivityChunkEntry, isLive: boolean, expandFileDetails?: boolean) => React.ReactNode;
}> = ({ entries, isLiveRun = false, isTailStalled = false, renderEntry }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isEarlierExpanded, setIsEarlierExpanded] = useState(false);
  const foldedBodyRef = useRef<HTMLDivElement>(null);
  const foldedContentRef = useRef<HTMLDivElement>(null);
  const earlierBodyRef = useRef<HTMLDivElement>(null);
  const earlierContentRef = useRef<HTMLDivElement>(null);

  const liveWindow = useMemo(
    () => (isLiveRun ? getLiveActivityWindow(entries) : null),
    [entries, isLiveRun],
  );
  const entryItems = useMemo(() => entries.map((entry) => entry.item), [entries]);
  const isFolded = !isLiveRun && shouldFoldActivityGroup(entryItems);
  const folded = useMemo(() => (isFolded ? entries : []), [entries, isFolded]);
  const visible = isFolded ? [] : entries;
  const foldedItems = useMemo(() => (isFolded ? entryItems : []), [entryItems, isFolded]);
  const summary = useMemo(() => getActivityGroupSummary(foldedItems), [foldedItems]);
  const fileSteps = foldedItems.filter((item) => getActivityStepKind(item) === ActivityStepKind.Edit);
  const hasFileError = fileSteps.some((item) => item.type === 'tool_group'
    && Boolean(item.group.toolResult?.metadata?.isError || item.group.toolResult?.metadata?.error));
  const foldedScroll = useProcessScroll(foldedBodyRef, foldedContentRef, isFolded && isExpanded, true);
  const earlierScroll = useProcessScroll(
    earlierBodyRef,
    earlierContentRef,
    liveWindow !== null && liveWindow.earlierStepCount > 0 && isEarlierExpanded,
    true,
  );

  const lastEntry = entries[entries.length - 1];
  // Only the running turn's tail run has live steps; its last step stops
  // reading as live once its streaming text has gone quiet.
  const isEntryLive = (entry: ActivityChunkEntry): boolean => (
    isLiveRun
    && isActivityItemLive(entry.item)
    && !(entry === lastEntry && isTailStalled)
  );
  const renderStep = (entry: ActivityChunkEntry) => (
    <React.Fragment key={getConsolidatedItemKey(entry.item)}>
      {renderEntry(entry, isEntryLive(entry), isFolded && getActivityStepKind(entry.item) === ActivityStepKind.Edit)}
    </React.Fragment>
  );

  const handleToggle = () => {
    const nextExpanded = !isExpanded;
    if (nextExpanded) foldedScroll.initialize('top');
    reportConversationBlockAction({
      actionType: nextExpanded ? 'activity_group_expand' : 'activity_group_collapse',
      blockType: 'activity_group',
      params: {
        stepCount: summary.stepCount,
        stepCountBucket: bucketCount(summary.stepCount),
        itemCount: folded.length,
        isStreaming: isLiveRun,
      },
    });
    setIsExpanded(nextExpanded);
  };

  if (liveWindow) {
    const { earlier, earlierStepCount, recent } = liveWindow;
    const handleEarlierToggle = () => {
      const nextExpanded = !isEarlierExpanded;
      if (nextExpanded) earlierScroll.initialize('top');
      reportConversationBlockAction({
        actionType: nextExpanded ? 'activity_earlier_expand' : 'activity_earlier_collapse',
        blockType: 'activity_group',
        params: {
          stepCount: earlierStepCount,
          stepCountBucket: bucketCount(earlierStepCount),
          itemCount: earlier.length,
          isStreaming: true,
        },
      });
      setIsEarlierExpanded(nextExpanded);
    };
    const earlierLabelKey = isEarlierExpanded
      ? (earlierStepCount === 1 ? 'coworkActivityHideEarlierStep' : 'coworkActivityHideEarlierSteps')
      : (earlierStepCount === 1 ? 'coworkActivityShowEarlierStep' : 'coworkActivityShowEarlierSteps');
    return (
      <div className="cowork-activity-scope space-y-1" data-activity-run="live">
        {earlierStepCount > 0 && (
          <div data-activity-earlier-steps={earlierStepCount}>
            <ActivityStepLine
              label={i18nService.t(earlierLabelKey).replace('{count}', String(earlierStepCount))}
              isExpanded={isEarlierExpanded}
              onToggle={handleEarlierToggle}
              groupHeader
              trailing={<ActivityDetailDisclosure isExpanded={isEarlierExpanded} />}
            />
            {isEarlierExpanded && (
              <div
                ref={earlierBodyRef}
                className="cowork-activity-group-body"
                data-activity-folded-steps
                data-scroll-up={earlierScroll.edges.canScrollUp || undefined}
                data-scroll-down={earlierScroll.edges.canScrollDown || undefined}
                {...earlierScroll.events}
              >
                <div ref={earlierContentRef} className="space-y-1">
                  {earlier.map(renderStep)}
                </div>
              </div>
            )}
          </div>
        )}
        {recent.map(renderStep)}
      </div>
    );
  }

  return (
    <div className="cowork-activity-scope space-y-1" data-activity-run="settled">
      {folded.length > 0 && (
        <div data-activity-run-summary>
          <ActivityStepLine
            kind={getActivityGroupStepKind(foldedItems)}
            label={getActivityGroupHeaderLabel(foldedItems)}
            hasError={hasFileError}
            isExpanded={isExpanded}
            onToggle={handleToggle}
            groupHeader
          />
          {isExpanded && (
            <div
              ref={foldedBodyRef}
              className="cowork-activity-group-body"
              data-activity-folded-steps
              data-scroll-up={foldedScroll.edges.canScrollUp || undefined}
              data-scroll-down={foldedScroll.edges.canScrollDown || undefined}
              {...foldedScroll.events}
            >
              <div ref={foldedContentRef} className="space-y-1">
                {folded.map(renderStep)}
              </div>
            </div>
          )}
        </div>
      )}
      {visible.map(renderStep)}
    </div>
  );
};

export default ActivityGroupBlock;
