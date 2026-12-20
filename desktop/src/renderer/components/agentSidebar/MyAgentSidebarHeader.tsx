import React from 'react';

import { i18nService } from '../../services/i18n';
import SidebarCreateAgentIcon from '../icons/SidebarCreateAgentIcon';
import Tooltip, { TooltipAlign, TooltipPosition } from '../ui/Tooltip';
import {
  SIDEBAR_HEADER_BUTTON_FOCUS_CLASS_NAME,
  SIDEBAR_HEADER_TOOLTIP_BUBBLE_CLASS_NAME,
} from './sidebarHeaderTooltip';
import SidebarTaskFilterButton, { SIDEBAR_TASK_FILTER_ENABLED } from './SidebarTaskFilterButton';
import {
  EMPTY_SIDEBAR_TASK_STATUS_COUNTS,
  type SidebarTaskFilter,
  type SidebarTaskStatusCounts,
} from './taskFilter';

interface MyAgentSidebarHeaderProps {
  taskFilter: SidebarTaskFilter;
  taskStatusCounts?: SidebarTaskStatusCounts;
  onTaskFilterChange: (filter: SidebarTaskFilter) => void;
  onCreateAgent: () => void;
}

const MyAgentSidebarHeader: React.FC<MyAgentSidebarHeaderProps> = ({
  taskFilter,
  taskStatusCounts = EMPTY_SIDEBAR_TASK_STATUS_COUNTS,
  onTaskFilterChange,
  onCreateAgent,
}) => {
  return (
    // DSH's workspace section header: 36px tall, label inset to the glyph
    // column, 28px action buttons ending 5px from the sidebar edge. The header
    // rides the sidebar surface instead of painting its own fill so the
    // macOS vibrancy tint stays continuous behind it.
    <div className="group -mx-2 flex h-9 items-center justify-between gap-1 pl-2 pr-[5px]">
      <h2 className="min-w-0 max-w-[45%] truncate pl-3 text-[length:var(--lobster-text-sidebarCompact)] font-normal leading-5 text-[color:var(--lobster-sidebar-label-tertiary)]">
        {i18nService.t('myAgents')}
      </h2>
      <div className="flex shrink-0 items-center gap-1">
        {SIDEBAR_TASK_FILTER_ENABLED && (
          <SidebarTaskFilterButton
            filter={taskFilter}
            onChange={onTaskFilterChange}
            statusCounts={taskStatusCounts}
            label={i18nService.t('sidebarFilter')}
            tooltipAlign={TooltipAlign.End}
          />
        )}
        <Tooltip
          content={i18nService.t('createNewAgent')}
          position={TooltipPosition.Bottom}
          align={TooltipAlign.End}
          delay={300}
          bubbleClassName={SIDEBAR_HEADER_TOOLTIP_BUBBLE_CLASS_NAME}
          className="shrink-0"
        >
          <button
            type="button"
            onClick={onCreateAgent}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-[color:var(--lobster-sidebar-label-secondary)] transition-colors hover:bg-[var(--lobster-sidebar-item-hover)] hover:text-foreground ${SIDEBAR_HEADER_BUTTON_FOCUS_CLASS_NAME}`}
            aria-label={i18nService.t('createNewAgent')}
          >
            <SidebarCreateAgentIcon className="h-4 w-4" />
          </button>
        </Tooltip>
      </div>
    </div>
  );
};

export default MyAgentSidebarHeader;
