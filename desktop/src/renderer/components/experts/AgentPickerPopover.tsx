import { CheckIcon, ChevronRightIcon, PlusIcon } from '@heroicons/react/24/outline';
import { ExpertUiEvent } from '@shared/agent/presets';
import { UsageEntry, UsageStage } from '@shared/analytics/usage';
import { ENABLE_EXPERT_PLAZA_UI } from '@shared/featureFlags';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { i18nService } from '../../services/i18n';
import { reportExpertJourney } from '../../services/usageAnalytics';
import type { RootState } from '../../store';
import { getAgentDisplayName, usesManagedPresetAvatar } from '../../utils/agentDisplay';
import AgentAvatarIcon from '../agent/AgentAvatarIcon';
import SearchIcon from '../icons/SearchIcon';

export interface AgentPickerOption {
  id: string;
  name?: string;
  description?: string;
  icon?: string;
  iconCustomized?: boolean;
  enabled?: boolean;
  source?: RootState['agent']['agents'][number]['source'];
}

interface AgentPickerPopoverProps {
  isOpen: boolean;
  anchorRef: React.RefObject<HTMLElement>;
  agents: AgentPickerOption[];
  currentAgentId: string;
  narrow?: boolean;
  preferredPlacement?: 'top' | 'bottom';
  showExplorePlaza?: boolean;
  onSelect: (agentId: string) => void;
  onExplore?: () => void;
  onClose: () => void;
}

const POPOVER_MARGIN = 12;
const DESKTOP_POPOVER_WIDTH = 320;
const NARROW_POPOVER_WIDTH = 224;
const PREFERRED_MIN_HEIGHT = 260;
const MENU_ROW_HOVER_CLASS =
  'hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] dark:hover:bg-foreground/[0.08] dark:focus-visible:bg-foreground/[0.08]';

const AgentPickerPopover: React.FC<AgentPickerPopoverProps> = ({
  isOpen,
  anchorRef,
  agents,
  currentAgentId,
  narrow = false,
  preferredPlacement = 'top',
  showExplorePlaza = false,
  onSelect,
  onExplore,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | null>(null);
  const [maxListHeight, setMaxListHeight] = useState(260);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const shownRef = useRef(false);

  const t = (key: string) => i18nService.t(key);
  const shouldShowSearch = !narrow;
  const shouldShowExplore = !narrow && showExplorePlaza && ENABLE_EXPERT_PLAZA_UI;

  const updatePosition = useCallback(() => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = narrow ? NARROW_POPOVER_WIDTH : DESKTOP_POPOVER_WIDTH;
    const clampedLeft = Math.max(
      POPOVER_MARGIN,
      Math.min(rect.left, window.innerWidth - width - POPOVER_MARGIN),
    );
    const spaceAbove = Math.max(0, rect.top - POPOVER_MARGIN - 6);
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - POPOVER_MARGIN - 6);

    const openUpward =
      narrow ||
      (preferredPlacement === 'top'
        ? spaceAbove >= PREFERRED_MIN_HEIGHT || spaceAbove >= spaceBelow
        : spaceBelow < PREFERRED_MIN_HEIGHT && spaceAbove > spaceBelow);
    const availableHeight = openUpward ? spaceAbove : spaceBelow;
    const chromeHeight = 8 + (shouldShowSearch ? 42 : 0) + (shouldShowExplore ? 41 : 0);
    const nextListHeight = Math.max(
      120,
      Math.min(narrow ? 220 : 268, availableHeight - chromeHeight),
    );

    setMaxListHeight(nextListHeight);
    setPopoverStyle({
      position: 'fixed',
      left: clampedLeft,
      width,
      maxWidth: `calc(100vw - ${POPOVER_MARGIN * 2}px)`,
      maxHeight: Math.max(180, availableHeight),
      zIndex: 10000,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + (narrow ? 8 : 6) }
        : { top: rect.bottom + 6 }),
    });
  }, [anchorRef, narrow, preferredPlacement, shouldShowExplore, shouldShowSearch]);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      shownRef.current = false;
      return;
    }
    if (shouldShowExplore && !shownRef.current) {
      shownRef.current = true;
      reportExpertJourney(UsageStage.View, {
        entry: UsageEntry.Picker,
        installedCount: agents.length,
      });
    }
    if (shouldShowSearch) {
      requestAnimationFrame(() => searchRef.current?.focus());
    }
  }, [agents.length, isOpen, shouldShowExplore, shouldShowSearch]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!anchorRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        onClose();
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault();
        onClose();
        anchorRef.current?.focus();
      }
    };

    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', handleClickOutside, true);
    document.addEventListener('keydown', handleEscape, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', handleClickOutside, true);
      document.removeEventListener('keydown', handleEscape, true);
    };
  }, [anchorRef, isOpen, onClose, updatePosition]);

  if (!isOpen || !popoverStyle) return null;

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matching = normalizedQuery
    ? agents.filter(agent =>
        `${getAgentDisplayName(agent)} ${agent.description ?? ''}`
          .toLocaleLowerCase()
          .includes(normalizedQuery),
      )
    : agents;

  return createPortal(
    <div
      ref={popoverRef}
      role="menu"
      aria-label={t('coworkSelectAgent')}
      style={popoverStyle}
      className={`dsh-menu-surface flex flex-col overflow-hidden p-1 ${
        narrow ? 'rounded-xl' : 'rounded-2xl'
      }`}
    >
      {shouldShowSearch && (
        <div className="mb-[3px] flex h-[38px] shrink-0 items-center gap-1.5 border-b-[0.5px] border-foreground/10 px-2 pb-[3px]">
          <SearchIcon className="pointer-events-none h-3.5 w-3.5 shrink-0 text-foreground/70" />
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={event => setQuery(event.target.value)}
            aria-label={t('expertSearchInstalled')}
            placeholder={t('expertSearchInstalled')}
            className="min-w-0 flex-1 bg-transparent p-0 text-[13px] font-normal leading-5 text-foreground outline-none placeholder:text-foreground/55"
          />
        </div>
      )}

      <div className="min-h-0 overflow-y-auto" style={{ maxHeight: maxListHeight }}>
        {!narrow && (
          <p className="px-[7px] pb-0.5 pt-1 text-[11px] font-medium leading-4 text-foreground/55">
            {t('expertInstalled')}
          </p>
        )}
        {matching.length === 0 ? (
          <p className="px-2 py-2 text-[13px] font-normal leading-5 text-foreground/45">
            {t('expertInstalledEmpty')}
          </p>
        ) : (
          matching.map(agent => {
            const isSelected = agent.id === currentAgentId;
            const displayName = getAgentDisplayName(agent);
            const hasDescription = Boolean(agent.description?.trim());
            return (
              <button
                key={agent.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onClick={() => onSelect(agent.id)}
                title={displayName}
                className={`group flex min-h-[34px] w-full items-center gap-1.5 px-2 py-1.5 text-left transition-colors focus:outline-none ${MENU_ROW_HOVER_CLASS} ${
                  narrow ? 'rounded-lg' : 'rounded-xl'
                }`}
              >
                <AgentAvatarIcon
                  value={agent.icon}
                  expertFallback={usesManagedPresetAvatar(agent)}
                  className="h-4 w-4 shrink-0 text-foreground/70"
                  iconClassName="h-3.5 w-3.5"
                  inheritColor
                />
                {narrow ? (
                  <span className="min-w-0 flex-1 truncate text-[13px] font-normal leading-5 text-foreground">
                    {displayName}
                  </span>
                ) : (
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-normal leading-5 text-foreground">
                      {displayName}
                    </div>
                    {hasDescription && (
                      <p
                        className="mt-0.5 truncate text-[12px] font-normal leading-4 text-foreground/45"
                        title={agent.description}
                      >
                        {agent.description}
                      </p>
                    )}
                  </div>
                )}
                <span className="grid h-3.5 w-3.5 shrink-0 place-items-center text-foreground">
                  {isSelected && <CheckIcon className="h-3.5 w-3.5" />}
                </span>
              </button>
            );
          })
        )}
      </div>

      {shouldShowExplore && (
        <div className="mt-[3px] shrink-0 border-t-[0.5px] border-foreground/10 pt-[3px]">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onExplore?.();
              onClose();
              window.dispatchEvent(new Event(ExpertUiEvent.OpenPlaza));
            }}
            className={`group flex min-h-[34px] w-full items-center gap-1.5 rounded-xl px-2 py-1.5 text-left transition-colors focus:outline-none ${MENU_ROW_HOVER_CLASS}`}
          >
            <PlusIcon className="h-3.5 w-3.5 shrink-0 text-foreground/70" strokeWidth={1.75} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-normal leading-5 text-foreground">
              {t('expertExploreMore')}
            </span>
            <span className="flex shrink-0 items-center gap-0.5 text-[11px] font-normal leading-4 text-foreground/45">
              {t('expertPlaza')}
              <ChevronRightIcon className="h-3.5 w-3.5" />
            </span>
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
};

export default AgentPickerPopover;
