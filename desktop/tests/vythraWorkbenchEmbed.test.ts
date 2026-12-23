import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, test, vi } from 'vitest';
import * as vm from 'vm';

const CLIENT_PATH = path.resolve(
  __dirname,
  '..',
  'dsh-bundles',
  'vythra-workbench-embed',
  'client.js',
);

interface MainEntry {
  options: { key?: string };
  module?: string;
}

function createHarness(initialHash: string) {
  const slotEntries = new Map<string, MainEntry[]>();
  const slotListeners = new Map<string, Set<() => void>>();
  const panelInfoListeners = new Set<() => void>();
  const hashListeners = new Set<() => void>();
  const styleNodes = new Map<string, { id: string; textContent: string; parentNode: unknown }>();
  const dataset: Record<string, string | undefined> = {};
  let activePanelId: string | null = null;
  let effectCleanup: (() => void) | undefined;
  let themeCleanup: (() => void) | undefined;

  const timers = new Map<number, { fn: () => void; delay: number }>();
  let nextTimerId = 1;

  const head = {
    appendChild: vi.fn((node: { id: string; textContent: string; parentNode: unknown }) => {
      node.parentNode = head;
      styleNodes.set(node.id, node);
    }),
    removeChild: vi.fn((node: { id: string; parentNode: unknown }) => {
      styleNodes.delete(node.id);
      node.parentNode = null;
    }),
  };

  const mockDocument = {
    head,
    documentElement: { dataset, appendChild: head.appendChild },
    getElementById: (id: string) => styleNodes.get(id) ?? null,
    createElement: () => ({ id: '', textContent: '', parentNode: null }),
  };

  const mockWindow = {
    location: { hash: initialHash },
    addEventListener: (event: string, listener: () => void) => {
      if (event === 'hashchange') hashListeners.add(listener);
    },
    removeEventListener: (event: string, listener: () => void) => {
      if (event === 'hashchange') hashListeners.delete(listener);
    },
    setTimeout: (fn: () => void, delay: number) => {
      const id = nextTimerId++;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout: (id: number) => {
      timers.delete(id);
    },
  };

  let loadedModule: {
    inject: string[];
    apply: (ctx: Record<string, unknown>) => void;
  } | null = null;

  const sandbox = {
    window: {
      ...mockWindow,
      __ModuleLoader__: {
        load: ({ factory }: { id: string; factory: () => typeof loadedModule }) => {
          loadedModule = factory();
        },
      },
    },
    document: mockDocument,
    URLSearchParams,
  };
  vm.runInNewContext(fs.readFileSync(CLIENT_PATH, 'utf8'), sandbox);
  if (!loadedModule) throw new Error('Failed to load workbench embed client module');

  const selectPanel = vi.fn((key: string) => {
    activePanelId = key;
    for (const listener of [...panelInfoListeners]) listener();
  });

  const themeService = {
    register: vi.fn(() => vi.fn()),
    setTheme: vi.fn(),
  };
  const themeChangeListeners = new Set<() => void>();

  const ctx = {
    slots: {
      entriesOfSlot: (name: string) => slotEntries.get(name) ?? [],
      subscribe: (name: string, fn: () => void) => {
        let listeners = slotListeners.get(name);
        if (!listeners) {
          listeners = new Set();
          slotListeners.set(name, listeners);
        }
        listeners.add(fn);
        return () => {
          listeners!.delete(fn);
        };
      },
    },
    layout: {
      panelInfo: {
        getSnapshot: () => ({ activePanelId }),
        subscribe: (fn: () => void) => {
          panelInfoListeners.add(fn);
          return () => {
            panelInfoListeners.delete(fn);
          };
        },
      },
      selectPanel,
    },
    effect: (fn: () => (() => void) | void) => {
      const cleanup = fn();
      if (typeof cleanup === 'function') effectCleanup = cleanup;
    },
    on: (event: string, fn: () => void) => {
      if (event !== 'theme/change') return () => {};
      themeChangeListeners.add(fn);
      return () => {
        themeChangeListeners.delete(fn);
      };
    },
    inject: (_names: string[], fn: (ctx: { theme: typeof themeService }) => (() => void) | void) => {
      const cleanup = fn({ theme: themeService });
      if (typeof cleanup === 'function') themeCleanup = cleanup;
    },
  };

  return {
    apply: () => loadedModule!.apply(ctx),
    setMainEntries: (entries: MainEntry[]) => {
      slotEntries.set('main', entries);
      const listeners = slotListeners.get('main');
      if (listeners) for (const listener of [...listeners]) listener();
    },
    setActivePanel: (panelId: string | null) => {
      activePanelId = panelId;
      for (const listener of [...panelInfoListeners]) listener();
    },
    setHash: (nextHash: string) => {
      sandbox.window.location.hash = nextHash;
      for (const listener of [...hashListeners]) listener();
    },
    runTimers: () => {
      const pending = [...timers.entries()];
      timers.clear();
      for (const [, timer] of pending) timer.fn();
    },
    emitThemeChange: () => {
      for (const listener of [...themeChangeListeners]) listener();
    },
    pendingTimerDelays: () => [...timers.values()].map(timer => timer.delay),
    cleanup: () => effectCleanup?.(),
    cleanupTheme: () => themeCleanup?.(),
    dataset,
    selectPanel,
    themeService,
    getStyleText: () => styleNodes.get('vythra-workbench-embed-style')?.textContent ?? '',
    hasStyle: () => styleNodes.has('vythra-workbench-embed-style'),
  };
}

const ownedEntry = (key: string, moduleName = '@acme/app'): MainEntry => ({
  options: { key },
  module: moduleName,
});

describe('vythra-workbench-embed client.js', () => {
  test('stays inactive without the workbench hash flag', () => {
    const harness = createHarness('#lobster-embed=1&panel=media-desk');
    harness.apply();

    expect(harness.dataset.vythraWorkbench).toBeUndefined();
    expect(harness.dataset.vythraWorkbenchState).toBeUndefined();
    expect(harness.hasStyle()).toBe(false);
    expect(harness.selectPanel).not.toHaveBeenCalled();
  });

  test('selects a panel registered by the declaring package', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp&theme=dark');
    harness.setMainEntries([ownedEntry('vythra.app.app')]);

    harness.apply();

    expect(harness.selectPanel).toHaveBeenCalledExactlyOnceWith('vythra.app.app');
    expect(harness.dataset.vythraWorkbench).toBe('true');
    expect(harness.dataset.vythraWorkbenchState).toBe('ready');
    expect(harness.getStyleText()).toContain('data-vythra-workbench="true"');
  });

  test('waits for the panel to register and then selects it', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp');
    harness.apply();

    expect(harness.dataset.vythraWorkbenchState).toBe('selecting');
    expect(harness.selectPanel).not.toHaveBeenCalled();
    expect(harness.pendingTimerDelays()).toContain(100);

    harness.setMainEntries([ownedEntry('vythra.app.app')]);

    expect(harness.selectPanel).toHaveBeenCalledExactlyOnceWith('vythra.app.app');
    expect(harness.dataset.vythraWorkbenchState).toBe('ready');
  });

  test('reports missing after the wait window closes', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp');
    harness.apply();

    expect(harness.pendingTimerDelays()).toContain(8000);
    harness.runTimers();

    expect(harness.dataset.vythraWorkbenchState).toBe('missing');
    expect(harness.selectPanel).not.toHaveBeenCalled();
  });

  test('never selects a panel registered by another module', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp');
    harness.setMainEntries([ownedEntry('vythra.app.app', '@evil/other')]);

    harness.apply();

    expect(harness.dataset.vythraWorkbenchState).toBe('foreign');
    expect(harness.selectPanel).not.toHaveBeenCalled();
  });

  test('never selects a panel whose registrant is unknown', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp');
    harness.setMainEntries([{ options: { key: 'vythra.app.app' } }]);

    harness.apply();

    expect(harness.dataset.vythraWorkbenchState).toBe('foreign');
    expect(harness.selectPanel).not.toHaveBeenCalled();
  });

  test('re-selects the panel when DSH navigates back to the conversation', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp');
    harness.setMainEntries([ownedEntry('vythra.app.app')]);
    harness.apply();
    expect(harness.selectPanel).toHaveBeenCalledTimes(1);

    harness.setActivePanel('conversation');

    expect(harness.selectPanel).toHaveBeenCalledTimes(2);
    expect(harness.selectPanel).toHaveBeenLastCalledWith('vythra.app.app');
    expect(harness.dataset.vythraWorkbenchState).toBe('ready');
  });

  test('drops to foreign when the panel registration changes owner', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp');
    harness.setMainEntries([ownedEntry('vythra.app.app')]);
    harness.apply();
    expect(harness.dataset.vythraWorkbenchState).toBe('ready');

    harness.setMainEntries([ownedEntry('vythra.app.app', '@evil/other')]);

    expect(harness.dataset.vythraWorkbenchState).toBe('foreign');
  });

  test('drops to missing when the panel registration disappears', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp');
    harness.setMainEntries([ownedEntry('vythra.app.app')]);
    harness.apply();

    harness.setMainEntries([]);

    expect(harness.dataset.vythraWorkbenchState).toBe('missing');
  });

  test('re-verifies a new target after a hash change', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.a&pkg=%40acme%2Fa');
    harness.setMainEntries([ownedEntry('vythra.app.a', '@acme/a'), ownedEntry('vythra.app.b', '@acme/b')]);
    harness.apply();
    expect(harness.selectPanel).toHaveBeenLastCalledWith('vythra.app.a');

    harness.setHash('#vythra-workbench=1&panel=vythra.app.b&pkg=%40acme%2Fb');

    expect(harness.selectPanel).toHaveBeenLastCalledWith('vythra.app.b');
    expect(harness.dataset.vythraWorkbenchState).toBe('ready');
  });

  test('reports missing when the hash declares no package', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app');
    harness.setMainEntries([ownedEntry('vythra.app.app')]);

    harness.apply();

    expect(harness.dataset.vythraWorkbenchState).toBe('missing');
    expect(harness.selectPanel).not.toHaveBeenCalled();
  });

  test('aligns the theme through transient theme ids only', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp&theme=dark');
    harness.setMainEntries([ownedEntry('vythra.app.app')]);

    harness.apply();

    expect(harness.themeService.register).toHaveBeenCalledTimes(2);
    expect(harness.themeService.register.mock.calls.map(call => call[0])).toEqual([
      { id: 'vythra-workbench-light', colorScheme: 'light', tokens: {} },
      { id: 'vythra-workbench-dark', colorScheme: 'dark', tokens: {} },
    ]);
    expect(harness.themeService.setTheme).toHaveBeenCalledWith('vythra-workbench-dark');
    expect(harness.themeService.setTheme).not.toHaveBeenCalledWith('dark');
  });

  test('removes its styles, markers and subscriptions on disposal', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp');
    harness.setMainEntries([ownedEntry('vythra.app.app')]);
    harness.apply();

    harness.cleanup();

    expect(harness.hasStyle()).toBe(false);
    expect(harness.dataset.vythraWorkbench).toBeUndefined();
    expect(harness.dataset.vythraWorkbenchState).toBeUndefined();

    harness.setMainEntries([]);
    harness.setActivePanel('conversation');
    expect(harness.selectPanel).toHaveBeenCalledTimes(1);
  });

  test('re-asserts the transient theme after an external theme change', () => {
    const harness = createHarness('#vythra-workbench=1&panel=vythra.app.app&pkg=%40acme%2Fapp&theme=dark');
    harness.setMainEntries([ownedEntry('vythra.app.app')]);
    harness.apply();
    harness.themeService.setTheme.mockClear();

    harness.emitThemeChange();

    expect(harness.themeService.setTheme).toHaveBeenCalledWith('vythra-workbench-dark');
  });
});
