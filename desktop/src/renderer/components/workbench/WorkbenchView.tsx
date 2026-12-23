import { ArrowPathIcon, ExclamationTriangleIcon, Squares2X2Icon } from '@heroicons/react/24/outline';
import React from 'react';

import { i18nService } from '@/services/i18n';
import { partitionWorkbenchItems, type WorkbenchAppItem } from '@/services/workbenchCatalog';

import { MANAGEMENT_BODY_TEXT, MANAGEMENT_PAGE_TITLE_TEXT } from '../common/managementTypography';
import ComposeIcon from '../icons/ComposeIcon';
import SidebarToggleIcon from '../icons/SidebarToggleIcon';
import { MAC_TRAFFIC_LIGHT_INSET_CLASS } from '../window/windowZoom';
import { WorkbenchAppCard } from './WorkbenchAppCard';

export interface WorkbenchViewProps {
  items: readonly WorkbenchAppItem[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenPanel: (item: WorkbenchAppItem) => void;
  onStartConversation: (item: WorkbenchAppItem) => void;
  onManagePlugins: () => void;
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onNewChat?: () => void;
  updateBadge?: React.ReactNode;
}

export const WorkbenchView: React.FC<WorkbenchViewProps> = ({
  items,
  loading,
  error,
  onRetry,
  onOpenPanel,
  onStartConversation,
  onManagePlugins,
  isSidebarCollapsed,
  onToggleSidebar,
  onNewChat,
  updateBadge,
}) => {
  const t = (key: string) => i18nService.t(key);
  const isMac = window.electron.platform === 'darwin';
  const isWindows = window.electron.platform === 'win32';
  const groups = partitionWorkbenchItems(items);
  const isEmpty = !loading && !error && items.length === 0;

  const renderGroup = (titleKey: string, groupItems: WorkbenchAppItem[]) => {
    if (groupItems.length === 0) return null;
    return (
      <section className="flex flex-col gap-3">
        <h2 className={`${MANAGEMENT_BODY_TEXT} font-medium text-secondary`}>{t(titleKey)}</h2>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
          {groupItems.map(item => (
            <WorkbenchAppCard
              key={item.packageName}
              item={item}
              onOpenPanel={onOpenPanel}
              onStartConversation={onStartConversation}
              onManagePlugins={onManagePlugins}
            />
          ))}
        </div>
      </section>
    );
  };

  return (
    <div data-skin-management-page="true" className="relative z-10 flex h-full flex-col bg-background">
      <div className="draggable flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <div className="flex min-w-0 items-center gap-2.5 h-8">
          {isSidebarCollapsed && !isWindows && (
            <div className={`non-draggable flex items-center gap-1 ${isMac ? MAC_TRAFFIC_LIGHT_INSET_CLASS : ''}`}>
              <button
                type="button"
                onClick={onToggleSidebar}
                aria-label={t('expand')}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface-raised"
              >
                <SidebarToggleIcon className="h-4 w-4" isCollapsed={true} />
              </button>
              <button
                type="button"
                onClick={onNewChat}
                aria-label={t('newChat')}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface-raised"
              >
                <ComposeIcon className="h-4 w-4" />
              </button>
              {updateBadge}
            </div>
          )}
          <Squares2X2Icon className="h-[18px] w-[18px] shrink-0 text-secondary" />
          <h1 className={`truncate ${MANAGEMENT_PAGE_TITLE_TEXT} font-semibold text-foreground`}>
            {t('workbenchTitle')}
          </h1>
        </div>

        <div className="non-draggable flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onRetry}
            title={t('workbenchReload')}
            aria-label={t('workbenchReload')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface-raised hover:text-foreground"
          >
            <ArrowPathIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onManagePlugins}
            className="inline-flex h-7 items-center rounded-lg px-2 text-xs text-secondary transition-colors hover:bg-surface-raised hover:text-foreground"
          >
            {t('workbenchManagePlugins')}
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
          <p className={`${MANAGEMENT_BODY_TEXT} text-secondary`}>{t('workbenchSubtitle')}</p>

          {error && (
            <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-surface p-4 dark:border-amber-900/60">
              <ExclamationTriangleIcon className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <p className={`${MANAGEMENT_BODY_TEXT} text-secondary`}>{error}</p>
            </div>
          )}

          {loading && items.length === 0 && (
            <div className="flex items-center justify-center gap-2 py-12">
              <ArrowPathIcon className="h-5 w-5 animate-spin text-secondary" />
              <p className="text-xs text-secondary">{t('workbenchLoadingCatalog')}</p>
            </div>
          )}

          {isEmpty && (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface px-6 py-12 text-center">
              <Squares2X2Icon className="h-8 w-8 text-secondary" />
              <h2 className="text-sm font-medium text-foreground">{t('workbenchEmptyTitle')}</h2>
              <p className={`max-w-md ${MANAGEMENT_BODY_TEXT} text-secondary`}>{t('workbenchEmptyDesc')}</p>
              <button
                type="button"
                onClick={onManagePlugins}
                className="inline-flex h-8 items-center rounded-lg bg-action px-3.5 text-xs font-medium text-action-foreground transition-colors hover:bg-action-hover"
              >
                {t('workbenchManagePlugins')}
              </button>
            </div>
          )}

          {renderGroup('workbenchGroupReady', groups.ready)}
          {renderGroup('workbenchGroupDisabled', groups.disabled)}
          {renderGroup('workbenchGroupAttention', groups.attention)}
        </div>
      </div>
    </div>
  );
};
