import { afterEach, expect, test, vi } from 'vitest';
import { LogReporterAction, reportYdAnalyzer } from './logReporter';

afterEach(() => vi.unstubAllGlobals());

test('skill events never reach the network or Electron bridge', async () => {
  const fetch = vi.fn();
  const bridge = vi.fn();
  vi.stubGlobal('window', { electron: { api: { fetch: bridge } } });
  vi.stubGlobal('fetch', fetch);
  await expect(reportYdAnalyzer({ action: LogReporterAction.SkillEnabled, skillId: 'pdf' })).resolves.toBe(false);
  expect(fetch).not.toHaveBeenCalled();
  expect(bridge).not.toHaveBeenCalled();
});
