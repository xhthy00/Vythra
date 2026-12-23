import React from 'react';

import {
  DSH_ENGINE_NAME,
  DSH_OPEN_SOURCE_REPO_URL,
  OPEN_SOURCE_LICENSE_URL,
  OPEN_SOURCE_REPO_URL,
} from '../../constants/openSource';
import { i18nService } from '../../services/i18n';
import { SETTINGS_DESCRIPTION_TEXT, SETTINGS_ITEM_TITLE_TEXT } from './settingsTypography';

export const AboutOpenSourceAction = {
  OpenRepo: 'open_source_repo',
  OpenLicense: 'open_source_license',
  OpenEngineRepo: 'open_source_engine_repo',
} as const;
export type AboutOpenSourceAction = typeof AboutOpenSourceAction[keyof typeof AboutOpenSourceAction];

interface AboutOpenSourceProps {
  onAction: (action: AboutOpenSourceAction) => void;
}

const infoRowClassName = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3';
const infoRowLinkClassName = `min-w-0 break-all text-right ${SETTINGS_DESCRIPTION_TEXT} text-secondary hover:text-foreground bg-transparent border-none appearance-none px-1.5 py-0.5 -mx-1.5 -my-0.5 rounded-md cursor-pointer focus:outline-none hover:bg-surface-raised transition-colors`;

const openExternalLink = (url: string): void => {
  void window.electron.shell.openExternal(url);
};

/** Info-card rows for the repository and license; rendered inside the About card. */
export const AboutOpenSourceRows: React.FC<AboutOpenSourceProps> = ({ onAction }) => (
  <>
    <div className={infoRowClassName}>
      <span className={`shrink-0 ${SETTINGS_ITEM_TITLE_TEXT} text-foreground`}>{i18nService.t('aboutSourceCode')}</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onAction(AboutOpenSourceAction.OpenRepo);
          openExternalLink(OPEN_SOURCE_REPO_URL);
        }}
        className={infoRowLinkClassName}
      >
        {OPEN_SOURCE_REPO_URL}
      </button>
    </div>
    <div className={infoRowClassName}>
      <span className={`shrink-0 ${SETTINGS_ITEM_TITLE_TEXT} text-foreground`}>{i18nService.t('aboutLicense')}</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onAction(AboutOpenSourceAction.OpenLicense);
          openExternalLink(OPEN_SOURCE_LICENSE_URL);
        }}
        className={infoRowLinkClassName}
      >
        {i18nService.t('aboutLicenseMit')}
      </button>
    </div>
  </>
);

/** Footer acknowledgement for the bundled DeepSeek Harness engine. */
export const AboutEngineAcknowledgement: React.FC<AboutOpenSourceProps> = ({ onAction }) => {
  const [before, after = ''] = i18nService.t('aboutEngineAcknowledgement').split('{link}');

  return (
    <p className="mt-4 text-center text-xs text-secondary">
      {before}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onAction(AboutOpenSourceAction.OpenEngineRepo);
          openExternalLink(DSH_OPEN_SOURCE_REPO_URL);
        }}
        className="inline bg-transparent border-none appearance-none p-0 text-inherit underline decoration-secondary/40 underline-offset-2 cursor-pointer hover:text-foreground hover:decoration-foreground/60 focus:outline-none focus-visible:underline transition-colors"
      >
        {DSH_ENGINE_NAME}
      </button>
      {after}
    </p>
  );
};
