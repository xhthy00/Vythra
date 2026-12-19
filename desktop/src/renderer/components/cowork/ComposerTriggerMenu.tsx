import {
  DocumentIcon,
  FolderIcon,
  PhotoIcon,
  SpeakerWaveIcon,
  VideoCameraIcon,
} from '@heroicons/react/24/outline';
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { i18nService } from '../../services/i18n';
import SkillIcon from '../icons/SkillIcon';
import type { ComposerTriggerCandidate } from './composerTriggerCandidates';
import type { ComposerTriggerMenuState } from './useComposerTriggerMenu';

interface ComposerTriggerMenuProps {
  menu: ComposerTriggerMenuState;
  position: { top: number; left: number; height: number };
  onSelect: (index: number, action?: 'pick' | 'drill') => void;
  onHover: (index: number) => void;
  onDismiss: () => void;
}

const MENU_WIDTH = 360;

function CandidateIcon({ candidate }: { candidate: ComposerTriggerCandidate }) {
  if (candidate.kind === 'skill') {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
        <SkillIcon className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (candidate.kind === 'media') {
    const Icon = candidate.icon === 'image'
      ? PhotoIcon
      : candidate.icon === 'video' ? VideoCameraIcon : SpeakerWaveIcon;
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-surface-raised text-secondary">
        <Icon className="h-3.5 w-3.5" />
      </span>
    );
  }
  const Icon = candidate.kind === 'directory' ? FolderIcon : DocumentIcon;
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-surface-raised text-secondary">
      <Icon className="h-3.5 w-3.5" />
    </span>
  );
}

const ComposerTriggerMenu: React.FC<ComposerTriggerMenuProps> = ({
  menu,
  position,
  onSelect,
  onHover,
  onDismiss,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) onDismiss();
    };
    document.addEventListener('mousedown', handleClickOutside, true);
    return () => document.removeEventListener('mousedown', handleClickOutside, true);
  }, [onDismiss]);

  const groupLabel = (key: ComposerTriggerMenuState['groups'][number]['key']) => {
    if (key === 'skills') return i18nService.t('composerTriggerSkills');
    if (key === 'media') return i18nService.t('composerTriggerMedia');
    return i18nService.t('composerTriggerFiles');
  };

  const width = Math.min(MENU_WIDTH, window.innerWidth - 16);
  const left = Math.max(8, Math.min(position.left, window.innerWidth - width - 8));
  const placeBelow = position.top < 320;
  const style: React.CSSProperties = {
    position: 'fixed',
    left,
    width,
    zIndex: 10000,
    ...(placeBelow
      ? { top: Math.min(position.top + position.height + 4, window.innerHeight - 80) }
      : { bottom: Math.max(8, window.innerHeight - position.top + 4) }),
  };
  const activeId = menu.activeIndex >= 0 ? `composer-trigger-option-${menu.activeIndex}` : undefined;
  let flatIndex = 0;

  return createPortal(
    <div
      ref={containerRef}
      role="listbox"
      aria-label={i18nService.t('composerTriggerMenuLabel')}
      aria-activedescendant={activeId}
      className="overflow-hidden rounded-xl border border-border bg-surface text-foreground shadow-popover"
      style={style}
    >
      <div className="max-h-[320px] overflow-y-auto p-1.5">
        {menu.loading && menu.items.length === 0 && (
          <div className="px-2.5 py-3 text-[13px] text-secondary">
            {i18nService.t('composerTriggerSearching')}
          </div>
        )}
        {menu.groups.map(group => (
          <div key={group.key} role="group" aria-label={groupLabel(group.key)}>
            <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium text-secondary">
              {groupLabel(group.key)}
            </div>
            {group.items.map(candidate => {
              const index = flatIndex;
              flatIndex += 1;
              const active = index === menu.activeIndex;
              const directoryHint = candidate.kind === 'directory'
                ? i18nService.t('composerTriggerFolderHint')
                : '';
              return (
                <button
                  id={`composer-trigger-option-${index}`}
                  key={candidate.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  tabIndex={-1}
                  onMouseEnter={() => onHover(index)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    onSelect(index, 'pick');
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                    active ? 'bg-primary/10 text-primary dark:bg-primary/20' : 'text-foreground hover:bg-surface-raised'
                  }`}
                >
                  <CandidateIcon candidate={candidate} />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="min-w-0 truncate text-[13px] font-medium leading-5">{candidate.label}</span>
                      {candidate.kind === 'skill' && (
                        <span className="shrink-0 text-[11px] text-secondary">{candidate.alias}</span>
                      )}
                    </span>
                    {(candidate.description || directoryHint) && (
                      <span className="block truncate text-[11px] leading-4 text-secondary">
                        {[candidate.description, directoryHint].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
        {!menu.loading && menu.items.length === 0 && (
          <div className="px-2.5 py-3 text-[13px] text-secondary">
            {menu.loadFailed
              ? i18nService.t('composerTriggerSearchFailed')
              : menu.token.trigger === '/'
                ? i18nService.t('composerTriggerNoSkills')
                : i18nService.t('composerTriggerNoFiles')}
          </div>
        )}
        {menu.loadFailed && menu.items.length > 0 && (
          <div className="px-2.5 py-1.5 text-[11px] text-secondary">
            {i18nService.t('composerTriggerSearchFailed')}
          </div>
        )}
      </div>
      <div className="border-t border-border px-3 py-1.5 text-[11px] text-secondary">
        {i18nService.t('composerTriggerKeyboardHint')}
      </div>
    </div>,
    document.body,
  );
};

export default ComposerTriggerMenu;
