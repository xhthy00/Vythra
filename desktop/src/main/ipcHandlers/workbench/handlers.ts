// Read-only IPC for the Vythra application workbench. It never writes to the
// DSH profile and never touches the existing plugin list contract: it only
// reports which installed bundles declare a `vythra.workbench` entry.

import { ipcMain } from 'electron';

import { WorkbenchIpc } from '../../../shared/dshEngine/hostConstants';
import type { DshHostManager } from '../../libs/dsh/dshHostManager';
import type { DshLocalizedText, DshPluginBundleInfo } from '../../libs/dsh/dshTypertClient';
import {
  buildWorkbenchApplications,
  type WorkbenchApplicationRecord,
  type WorkbenchCandidate,
  type WorkbenchLocalizedText,
} from '../../libs/workbench/workbenchCatalog';
import {
  type DshProfilePluginInfo,
  isManagedDshBundle,
  readInstalledProfilePlugins,
} from '../dshHost/pluginOperations';

export interface WorkbenchListApplicationsResult {
  ok: boolean;
  applications: WorkbenchApplicationRecord[];
  error?: string;
}

export function toWorkbenchLocalizedText(value: DshLocalizedText | undefined): WorkbenchLocalizedText | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') return value.trim() ? { en: value } : undefined;
  const en = typeof value.en === 'string' && value.en.trim() ? value.en : undefined;
  const zh = typeof value.zh === 'string' && value.zh.trim() ? value.zh : undefined;
  if (!en && !zh) return undefined;
  return { ...(en ? { en } : {}), ...(zh ? { zh } : {}) };
}

/** Live `pluginManager/listBundles` rows: installed user bundles only. */
export function buildCandidatesFromBundles(bundles: readonly DshPluginBundleInfo[]): WorkbenchCandidate[] {
  return bundles
    // Keep profile entries the live list reports as enabled but not installed;
    // the package directory check drops the ones that are truly absent.
    .filter(bundle => (bundle.installed || bundle.enabled) && !isManagedDshBundle(bundle.name))
    .map((bundle) => {
      const title = toWorkbenchLocalizedText(bundle.meta?.title);
      const description = toWorkbenchLocalizedText(bundle.meta?.description);
      return {
        packageName: bundle.name,
        enabled: bundle.enabled,
        ...(bundle.version ? { version: bundle.version } : {}),
        ...(title ? { title } : {}),
        ...(description ? { description } : {}),
        ...(bundle.meta?.icon ? { icon: bundle.meta.icon } : {}),
        ...(bundle.error?.code ? { pluginErrorCode: bundle.error.code } : {}),
      };
    });
}

/** Profile-manifest fallback used while the DSH host is not ready. */
export function buildCandidatesFromProfilePlugins(plugins: readonly DshProfilePluginInfo[]): WorkbenchCandidate[] {
  return plugins
    .filter(plugin => !plugin.managed)
    .map(plugin => ({ packageName: plugin.name, enabled: plugin.enabled }));
}

function getLiveClient(manager: DshHostManager): { listPluginBundles(): Promise<DshPluginBundleInfo[]> } | null {
  if (typeof manager.isReady !== 'function' || !manager.isReady()) return null;
  if (typeof manager.getClient !== 'function') return null;
  try {
    const client = manager.getClient();
    return client && typeof client.listPluginBundles === 'function' ? client : null;
  } catch {
    return null;
  }
}

export function registerWorkbenchHandlers(deps: {
  getHostManager: () => DshHostManager | null;
}): void {
  ipcMain.handle(WorkbenchIpc.ListApplications, async (): Promise<WorkbenchListApplicationsResult> => {
    const manager = deps.getHostManager();
    if (!manager) return { ok: false, applications: [], error: 'DSH host manager not initialized' };

    try {
      const profileDir = manager.getStatus().profileDir;
      const client = getLiveClient(manager);
      let candidates: WorkbenchCandidate[] | null = null;
      if (client) {
        try {
          candidates = buildCandidatesFromBundles(await client.listPluginBundles());
        } catch (error) {
          console.warn('[Workbench] pluginManager/listBundles failed; falling back to profile manifest:', error);
        }
      }
      if (!candidates) {
        candidates = buildCandidatesFromProfilePlugins(readInstalledProfilePlugins(profileDir));
      }
      return { ok: true, applications: buildWorkbenchApplications({ candidates, profileDir }) };
    } catch (error) {
      console.warn('[Workbench] Failed to list workbench applications:', error);
      return { ok: false, applications: [], error: error instanceof Error ? error.message : String(error) };
    }
  });
}
