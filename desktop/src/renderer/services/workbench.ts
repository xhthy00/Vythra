// Renderer access to the read-only Vythra workbench catalog. The main process
// owns the data; this module only forwards the call and re-exports the shared
// types so components never import a main-process module.

import type {
  WorkbenchApplicationRecord,
  WorkbenchLocalizedText,
} from '../../shared/workbench/types';

export type { WorkbenchApplicationRecord, WorkbenchLocalizedText };

export interface WorkbenchListApplicationsResult {
  ok: boolean;
  applications: WorkbenchApplicationRecord[];
  error?: string;
}

export async function listWorkbenchApplications(): Promise<WorkbenchListApplicationsResult> {
  try {
    const result = await window.electron?.workbench?.listApplications?.();
    if (!result) return { ok: false, applications: [], error: 'workbench API unavailable' };
    return {
      ok: result.ok === true,
      applications: Array.isArray(result.applications) ? result.applications : [],
      ...(result.error ? { error: result.error } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      applications: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function pickWorkbenchLocalizedText(
  text: WorkbenchLocalizedText | undefined,
  language: 'zh' | 'en',
): string | undefined {
  if (!text) return undefined;
  const preferred = language === 'zh' ? text.zh : text.en;
  const fallback = language === 'zh' ? text.en : text.zh;
  return preferred?.trim() || fallback?.trim() || undefined;
}
