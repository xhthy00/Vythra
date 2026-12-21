import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, test, vi } from 'vitest';

const MODULE_URL = pathToFileURL(
  path.resolve('dsh-bundles/lobsterai-host/plugins/cua-settings.mjs'),
).href;

async function loadModule(): Promise<Record<string, (...args: any[]) => Promise<any>>> {
  return await import(MODULE_URL) as Record<string, (...args: any[]) => Promise<any>>;
}

function fixture() {
  const override = { enabled: false, blockSystemInput: true, blockPreview: false, blockAnimations: false };
  const entry = { options: { id: 'ui-cua', name: '@deepseek-ai/dsh-cua' } };
  const access = {
    systemInputConfiguration: vi.fn(() => ({ blocked: override.blockSystemInput, writable: true })),
    systemStatus: vi.fn(async () => ({
      platform: 'windows', sessionLocked: false, captureAvailable: true, elevated: false,
      helper: { name: 'dsh-cua-windows.exe' },
    })),
    applications: vi.fn(async () => ({
      allowedApps: [{ id: 'a'.repeat(64), name: 'Notepad', idPath: '', executablePath: 'C:/Windows/notepad.exe' }],
      blockedApps: [],
      persistentAvailable: true,
    })),
    applicationIcons: vi.fn(async () => ({ 'C:/Windows/notepad.exe': 'data:image/png;base64,AAAA' })),
    setSystemInputBlocked: vi.fn(async (blocked: boolean) => { override.blockSystemInput = blocked; }),
    revoke: vi.fn(async () => undefined),
    retryApproval: vi.fn(async () => undefined),
    requestPermission: vi.fn(async () => undefined),
    openSettings: vi.fn(async () => undefined),
    sessionApps: vi.fn(async function* () {
      yield [
        { appId: 'a'.repeat(64), appName: 'Notepad', lastUsedAt: 123, status: 'running' },
      ];
    }),
  };
  const editor = {
    configuration: vi.fn(() => [{ entry, inherited: { enabled: false }, override }]),
    entries: vi.fn(() => [entry]),
    edit: vi.fn(async (_entry: unknown, change: (current: Record<string, unknown>) => Record<string, unknown>) => {
      Object.assign(override, change({ ...override }));
    }),
  };
  let cua: typeof access | null = null;
  const animationPreference = { available: vi.fn(() => true) };
  const ctx = {
    get: (name: string) => name === 'configEditor' ? editor
      : name === 'cuaAccess' ? cua
        : name === 'cuaAnimationPreference' ? animationPreference : undefined,
  };
  return { ctx, editor, access, animationPreference, setCua: (value: typeof access | null) => { cua = value; }, override };
}

describe('DSH native Computer Use host settings bridge', () => {
  test('reads effective ui-cua config and decorated cuaAccess state', async () => {
    const m = await loadModule();
    const f = fixture();
    expect(await m.getComputerUseState(f.ctx)).toMatchObject({
      supported: true,
      enabled: false,
      applied: false,
      animationsAvailable: false,
      access: null,
    });

    f.override.enabled = true;
    f.setCua(f.access);
    const state = await m.getComputerUseState(f.ctx);
    expect(state).toMatchObject({
      enabled: true,
      applied: true,
      blockAnimations: false,
      animationsAvailable: true,
      access: {
        systemInput: { blocked: true, writable: true },
        systemStatus: { platform: 'windows', sessionLocked: false },
        applications: {
          persistentAvailable: true,
          allowedApps: [{
            name: 'Notepad',
            icon: 'data:image/png;base64,AAAA',
          }],
        },
        errors: [],
      },
    });
  });

  test('persists ui-cua.enabled through the DSH config editor', async () => {
    const m = await loadModule();
    const f = fixture();
    f.setCua(f.access);
    await m.setComputerUseEnabled(f.ctx, true);
    expect(f.editor.edit).toHaveBeenCalledTimes(1);
    expect(f.override.enabled).toBe(true);
    await m.setComputerUseEnabled(f.ctx, false);
    expect(f.override.enabled).toBe(false);
    await expect(m.setComputerUseEnabled(f.ctx, 'yes')).rejects.toThrow('enabled must be a boolean');
  });

  test('uses the cuaAccess system input policy and validates app ids', async () => {
    const m = await loadModule();
    const f = fixture();
    f.setCua(f.access);
    await m.setComputerUseSystemInputBlocked(f.ctx, false);
    expect(f.access.setSystemInputBlocked).toHaveBeenCalledWith(false);
    await expect(m.setComputerUseSystemInputBlocked(f.ctx, 'no')).rejects.toThrow('blocked must be a boolean');

    const id = 'b'.repeat(64);
    await m.revokeComputerUseApplication(f.ctx, id);
    await m.retryComputerUseApplication(f.ctx, id);
    expect(f.access.revoke).toHaveBeenCalledWith(id);
    expect(f.access.retryApproval).toHaveBeenCalledWith(id);
    await expect(m.revokeComputerUseApplication(f.ctx, '../not-an-id')).rejects.toThrow('Invalid Computer Use application id');
  });

  test('refuses to change a provider-managed system input policy', async () => {
    const m = await loadModule();
    const f = fixture();
    f.setCua({ ...f.access, systemInputConfiguration: () => ({ blocked: true, writable: false }) });
    await expect(m.setComputerUseSystemInputBlocked(f.ctx, false)).rejects.toThrow('provider configuration');
  });

  test('persists DSH reduced-motion mode through ui-cua.blockAnimations', async () => {
    const m = await loadModule();
    const f = fixture();
    f.setCua(f.access);
    await m.setComputerUseBlockAnimations(f.ctx, true);
    expect(f.override.blockAnimations).toBe(true);
    expect((await m.getComputerUseState(f.ctx)).blockAnimations).toBe(true);
    await m.setComputerUseBlockAnimations(f.ctx, false);
    expect(f.override.blockAnimations).toBe(false);
    await expect(m.setComputerUseBlockAnimations(f.ctx, 'yes')).rejects.toThrow('blocked must be a boolean');
  });

  test('reads the first per-session app activity snapshot without waiting for the stream to end', async () => {
    const m = await loadModule();
    const f = fixture();
    expect(await m.getComputerUseSessionApps(f.ctx, 'session-1')).toEqual([]);
    f.setCua(f.access);
    expect(await m.getComputerUseSessionApps(f.ctx, 'session-1')).toEqual([
      { appId: 'a'.repeat(64), appName: 'Notepad', lastUsedAt: 123, status: 'running' },
    ]);
    expect(f.access.sessionApps).toHaveBeenCalledWith('session-1', expect.any(AbortSignal));
    await expect(m.getComputerUseSessionApps(f.ctx, '')).rejects.toThrow('sessionId is required');
  });

  test('routes macOS permission requests and settings through cuaAccess', async () => {
    const m = await loadModule();
    const f = fixture();
    f.setCua(f.access);
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    try {
      await m.requestComputerUsePermission(f.ctx, 'accessibility', 'zh');
      expect(f.access.requestPermission).toHaveBeenCalledWith('accessibility', 'zh');
      await m.requestComputerUsePermission(f.ctx, 'screenRecording', '');
      expect(f.access.requestPermission).toHaveBeenLastCalledWith('screenRecording', 'en');
      await m.openComputerUsePermissionSettings(f.ctx, 'screenRecording', 'en');
      expect(f.access.openSettings).toHaveBeenCalledWith('screenRecording', 'en');
      await expect(m.requestComputerUsePermission(f.ctx, 'microphone', 'en'))
        .rejects.toThrow('Unknown Computer Use system permission');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });

  test('does not expose macOS permission actions on Windows', async () => {
    const m = await loadModule();
    const f = fixture();
    f.setCua(f.access);
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      await expect(m.requestComputerUsePermission(f.ctx, 'accessibility', 'en'))
        .rejects.toThrow('only available on macOS');
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    }
  });
});
