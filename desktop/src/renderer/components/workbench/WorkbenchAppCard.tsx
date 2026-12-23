import { ArrowRightIcon, ChatBubbleLeftRightIcon, PuzzlePieceIcon } from '@heroicons/react/24/outline';
import React from 'react';

import { i18nService } from '@/services/i18n';
import type { WorkbenchActionState, WorkbenchAppItem } from '@/services/workbenchCatalog';

import { MANAGEMENT_BODY_TEXT, MANAGEMENT_META_TEXT, MANAGEMENT_TITLE_TEXT } from '../common/managementTypography';

export function workbenchIssueMessageKey(code: string): string {
  switch (code) {
    case 'unsupported-schema': return 'workbenchIssueUnsupportedSchema';
    case 'entry-missing': return 'workbenchIssueEntryMissing';
    case 'invalid-panel-key': return 'workbenchIssueInvalidPanelKey';
    case 'invalid-agent-preset': return 'workbenchIssueInvalidAgentPreset';
    case 'reserved-agent-preset': return 'workbenchIssueReservedAgentPreset';
    case 'client-entry-unsupported': return 'workbenchIssueClientEntryUnsupported';
    case 'panel-key-conflict': return 'workbenchIssuePanelKeyConflict';
    case 'agent-preset-conflict': return 'workbenchIssueAgentPresetConflict';
    case 'plugin-disabled': return 'workbenchIssuePluginDisabled';
    case 'plugin-error': return 'workbenchIssuePluginError';
    case 'preset-not-found': return 'workbenchIssuePresetNotFound';
    case 'preset-broken': return 'workbenchIssuePresetBroken';
    case 'panel-missing': return 'workbenchPanelMissing';
    case 'panel-foreign': return 'workbenchPanelForeign';
    default: return 'workbenchIssueUnknown';
  }
}

function describeAction(action: WorkbenchActionState | null): string | null {
  if (!action || action.kind === 'available') return null;
  if (action.kind === 'checking') return i18nService.t('workbenchChecking');
  return i18nService.t(workbenchIssueMessageKey(action.reason));
}

export interface WorkbenchAppCardProps {
  item: WorkbenchAppItem;
  onOpenPanel: (item: WorkbenchAppItem) => void;
  onStartConversation: (item: WorkbenchAppItem) => void;
  onManagePlugins: () => void;
}

export const WorkbenchAppCard: React.FC<WorkbenchAppCardProps> = ({
  item,
  onOpenPanel,
  onStartConversation,
  onManagePlugins,
}) => {
  const t = (key: string) => i18nService.t(key);
  const panelHint = describeAction(item.panel);
  const conversationHint = describeAction(item.conversation);
  const issueText = item.issue ? t(workbenchIssueMessageKey(item.issue.code)) : null;

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <div className="flex min-w-0 items-start gap-3">
        {item.icon ? (
          <img src={item.icon} alt="" className="h-8 w-8 shrink-0 rounded object-contain" />
        ) : (
          <PuzzlePieceIcon className="h-8 w-8 shrink-0 text-secondary" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className={`truncate ${MANAGEMENT_TITLE_TEXT} font-medium text-foreground`}>
              {item.title}
            </h3>
            {item.version && (
              <span className={`shrink-0 ${MANAGEMENT_META_TEXT} text-muted`}>v{item.version}</span>
            )}
            {item.status === 'disabled' && (
              <span className={`shrink-0 rounded-md bg-surface-raised px-1.5 py-0.5 ${MANAGEMENT_META_TEXT} text-secondary`}>
                {t('workbenchStatusDisabled')}
              </span>
            )}
            {item.status === 'attention' && (
              <span className={`shrink-0 rounded-md bg-amber-400/15 px-1.5 py-0.5 ${MANAGEMENT_META_TEXT} text-amber-600 dark:text-amber-400`}>
                {t('workbenchStatusAttention')}
              </span>
            )}
          </div>
          <p className={`mt-0.5 truncate ${MANAGEMENT_META_TEXT} text-muted`}>{item.packageName}</p>
          {item.description && (
            <p className={`mt-1 line-clamp-2 ${MANAGEMENT_BODY_TEXT} text-secondary`}>{item.description}</p>
          )}
          {issueText && (
            <p className={`mt-1 ${MANAGEMENT_META_TEXT} text-amber-600 dark:text-amber-400`}>{issueText}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {item.panel && item.panel.kind === 'available' && (
          <button
            type="button"
            onClick={() => onOpenPanel(item)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-action px-3 text-xs font-medium text-action-foreground transition-colors hover:bg-action-hover"
          >
            <span>{t('workbenchOpenApp')}</span>
            <ArrowRightIcon className="h-3.5 w-3.5" />
          </button>
        )}

        {item.conversation && item.conversation.kind === 'available' && (
          <button
            type="button"
            onClick={() => onStartConversation(item)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-raised"
          >
            <ChatBubbleLeftRightIcon className="h-3.5 w-3.5" />
            <span>{t('workbenchStartConversation')}</span>
          </button>
        )}

        {item.status === 'disabled' && (
          <button
            type="button"
            onClick={onManagePlugins}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-raised"
          >
            {t('workbenchEnable')}
          </button>
        )}

        {item.status === 'attention' && (
          <button
            type="button"
            onClick={onManagePlugins}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-raised"
          >
            {t('workbenchManagePlugins')}
          </button>
        )}

        {panelHint && (
          <span className={`${MANAGEMENT_META_TEXT} text-muted`}>
            {t('workbenchOpenApp')}：{panelHint}
          </span>
        )}
        {conversationHint && (
          <span className={`${MANAGEMENT_META_TEXT} text-muted`}>
            {t('workbenchStartConversation')}：{conversationHint}
          </span>
        )}
      </div>
    </div>
  );
};
