import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const testState = vi.hoisted(() => ({
  getInstallationId: vi.fn<() => Promise<string | null>>(),
  userId: 'first-user',
}));

vi.mock('../store', () => ({
  store: {
    getState: () => ({
      auth: {
        isLoggedIn: true,
        user: { yid: testState.userId },
        quota: { subscriptionStatus: 'active' },
      },
    }),
  },
}));

vi.mock('./config', () => ({
  configService: {
    getConfig: () => ({
      language: 'zh',
      usageAnalyticsEnabled: true,
      app: { isDevelopment: false, testMode: false },
    }),
  },
}));

vi.mock('./installationId', () => ({
  getInstallationId: testState.getInstallationId,
}));

import { LogReporterAction, reportYdAnalyzer } from './logReporter';

beforeEach(() => {
  vi.useFakeTimers();
  testState.userId = 'first-user';
  testState.getInstallationId
    .mockReset()
    .mockResolvedValueOnce(null)
    .mockResolvedValue('installation-uuid');
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('a previous opt-in never starts an identity lookup or schedules a retry', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('window', { electron: { api: { fetch } } });
  await expect(reportYdAnalyzer({ action: LogReporterAction.PublishingEntryAction })).resolves.toBe(false);
  testState.userId = 'second-user';
  await vi.advanceTimersByTimeAsync(5_000);
  expect(testState.getInstallationId).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
