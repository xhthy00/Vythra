import { CheckIcon, ChevronRightIcon, PlusIcon } from '@heroicons/react/24/outline';
import { ExpertUiEvent } from '@shared/agent/presets';
import { UsageEntry, UsageStage } from '@shared/analytics/usage';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';

import { i18nService } from '../../services/i18n';
import { reportExpertJourney } from '../../services/usageAnalytics';
import type { RootState } from '../../store';
import { getAgentDisplayName, usesManagedPresetAvatar } from '../../utils/agentDisplay';
import AgentAvatarIcon from '../agent/AgentAvatarIcon';
import {
  PROMPT_MENU_ROW_CLASS,
  PROMPT_SUBMENU_POSITION_CLASS,
  type PromptMenuItemControl,
  PromptSubmenuSide,
} from '../common/promptSubmenu';
import SearchIcon from '../icons/SearchIcon';
import SidebarExpertIcon from '../icons/SidebarExpertIcon';

interface ExpertPickerMenuItemProps {
  disabled?: boolean;
  menuItem: PromptMenuItemControl;
  onSelect: (agentId: string) => void;
  onExplore: () => void;
}

/** Kept inside the add-menu DOM so its existing outside-click handling applies. */
const ExpertPickerMenuItem: React.FC<ExpertPickerMenuItemProps> = ({
  disabled,
  menuItem,
  onSelect,
  onExplore,
}) => {
  const [query, setQuery] = useState('');
  const [maxHeight, setMaxHeight] = useState<number>();
  const [maxListHeight, setMaxListHeight] = useState(180);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef(false);
  const { agents, currentAgentId } = useSelector((state: RootState) => state.agent);
  const t = (key: string) => i18nService.t(key);
  const matching = agents.filter(
    agent =>
      agent.enabled &&
      `${getAgentDisplayName(agent)} ${agent.description}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const show = (focusSearch = false) => {
    if (disabled) return;
    if (!shownRef.current) {
      shownRef.current = true;
      reportExpertJourney(UsageStage.View, {
        entry: UsageEntry.Picker,
        installedCount: agents.filter(agent => agent.enabled).length,
      });
    }
    menuItem.onOpenChange(true);
    if (focusSearch) requestAnimationFrame(() => searchRef.current?.focus());
  };

  useEffect(() => {
    if (!menuItem.open) {
      setQuery('');
      shownRef.current = false;
    }
  }, [menuItem.open]);

  useLayoutEffect(() => {
    if (!menuItem.open || !popoverRef.current) return;
    // The submenu grows upward from the add menu; keep its search and footer visible.
    setMaxHeight(Math.max(0, popoverRef.current.getBoundingClientRect().bottom - 16));
    if (buttonRef.current) {
      setMaxListHeight(
        Math.max(180, Math.min(300, buttonRef.current.getBoundingClientRect().bottom - 72)),
      );
    }
  }, [menuItem.open, menuItem.side]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={menuItem.open}
        disabled={disabled}
        onMouseEnter={() => show()}
        onFocus={() => show()}
        onClick={() => show(true)}
        onKeyDown={event => {
          if (
            event.key === (menuItem.side === PromptSubmenuSide.Left ? 'ArrowLeft' : 'ArrowRight')
          ) {
            event.preventDefault();
            show(true);
          }
        }}
        className={`${PROMPT_MENU_ROW_CLASS} ${menuItem.open ? 'bg-surface-raised' : 'hover:bg-surface-raised'}`}
      >
        <SidebarExpertIcon className="h-5 w-5 shrink-0 text-secondary" />
        <span className="min-w-0 flex-1 truncate">{t('expertSummonMenu')}</span>
        <ChevronRightIcon className="h-4 w-4 shrink-0 text-secondary" />
      </button>
      {menuItem.open && (
        <div
          ref={popoverRef}
          role="menu"
          aria-label={t('expertInstalled')}
          style={{ maxHeight }}
          className={`${PROMPT_SUBMENU_POSITION_CLASS[menuItem.side]} dsh-menu-surface z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl p-1`}
        >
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
          <div className="min-h-0 overflow-y-auto" style={{ height: maxListHeight }}>
            <p className="px-[7px] pb-0.5 pt-1 text-[11px] font-medium leading-4 text-foreground/55">
              {t('expertInstalled')}
            </p>
            {matching.length === 0 ? (
              <p className="px-2 py-2 text-[13px] font-normal leading-5 text-foreground/45">
                {t('expertInstalledEmpty')}
              </p>
            ) : (
              matching.map(agent => (
                <button
                  key={agent.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={agent.id === currentAgentId}
                  onClick={() => onSelect(agent.id)}
                  className="group flex min-h-[34px] w-full items-center gap-1.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-foreground/[0.06] focus:outline-none focus-visible:bg-foreground/[0.06] dark:hover:bg-foreground/[0.08] dark:focus-visible:bg-foreground/[0.08]"
                >
                  <AgentAvatarIcon
                    value={agent.icon}
                    expertFallback={usesManagedPresetAvatar(agent)}
                    className="h-4 w-4 shrink-0 text-foreground/70"
                    iconClassName="h-3.5 w-3.5"
                    inheritColor
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate text-[13px] font-normal leading-5 text-foreground"
                      title={getAgentDisplayName(agent)}
                    >
                      {getAgentDisplayName(agent)}
                    </div>
                    {agent.description && (
                      <p
                        className="mt-0.5 truncate text-[12px] font-normal leading-4 text-foreground/45"
                        title={agent.description}
                      >
                        {agent.description}
                      </p>
                    )}
                  </div>
                  <span className="grid h-3.5 w-3.5 shrink-0 place-items-center text-foreground">
                    {agent.id === currentAgentId && <CheckIcon className="h-3.5 w-3.5" />}
                  </span>
                </button>
              ))
            )}
          </div>
          <div className="mt-[3px] shrink-0 border-t-[0.5px] border-foreground/10 pt-[3px]">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onExplore();
                window.dispatchEvent(new Event(ExpertUiEvent.OpenPlaza));
              }}
              className="group flex min-h-[34px] w-full items-center gap-1.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-foreground/[0.06] focus:outline-none focus-visible:bg-foreground/[0.06] dark:hover:bg-foreground/[0.08] dark:focus-visible:bg-foreground/[0.08]"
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
        </div>
      )}
    </>
  );
};

export default ExpertPickerMenuItem;
