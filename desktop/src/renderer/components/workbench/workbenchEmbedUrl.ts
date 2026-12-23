// Pure URL helpers for the Vythra workbench embed mode. The workbench webview
// only ever loads the live DSH origin returned by the host; the hash selects
// one declared panel and names the package that must own it.

export const WORKBENCH_HASH_FLAG = 'vythra-workbench';

export interface WorkbenchEmbedTarget {
  panelKey: string;
  packageName: string;
  theme: 'light' | 'dark';
}

export function buildWorkbenchEmbedHash(target: WorkbenchEmbedTarget): string {
  return new URLSearchParams({
    [WORKBENCH_HASH_FLAG]: '1',
    panel: target.panelKey,
    pkg: target.packageName,
    theme: target.theme,
  }).toString();
}

export function buildWorkbenchEmbedUrl(baseUrl: string, target: WorkbenchEmbedTarget): string {
  const hash = buildWorkbenchEmbedHash(target);
  try {
    const parsed = new URL(baseUrl);
    parsed.hash = hash;
    return parsed.href;
  } catch {
    return `${baseUrl.split('#')[0]}#${hash}`;
  }
}
