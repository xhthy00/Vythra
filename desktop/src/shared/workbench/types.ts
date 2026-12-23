// Shared shapes for the Vythra application workbench catalog. Kept in `shared`
// so the renderer never imports a main-process module for its types.

import type { VythraWorkbenchDeclaration, WorkbenchIssue } from './manifest';

export interface WorkbenchLocalizedText {
  en?: string;
  zh?: string;
}

/** One installed bundle that might declare a workbench entry. */
export interface WorkbenchCandidate {
  packageName: string;
  enabled: boolean;
  version?: string;
  title?: WorkbenchLocalizedText;
  description?: WorkbenchLocalizedText;
  icon?: string;
  pluginErrorCode?: string;
}

export interface WorkbenchApplicationRecord {
  packageName: string;
  version?: string;
  enabled: boolean;
  title?: WorkbenchLocalizedText;
  description?: WorkbenchLocalizedText;
  icon?: string;
  pluginErrorCode?: string;
  declaration?: VythraWorkbenchDeclaration;
  issue?: WorkbenchIssue;
}
