import path from 'node:path';
import { app, ipcMain, type BrowserWindow, type IpcMainEvent } from 'electron';
import type { ChildProcess } from 'node:child_process';
import type { DshHostManager } from './dshHostManager';
import { DshOpsAction } from '../../../shared/dshEngine/hostConstants';

type Capture = { id: string; media?: { rx: string } };
type Textures = {
  channel: {
    attach(
      child: ChildProcess,
      host: { stopping(): boolean; fail(e: Error): void },
    ): (msg: unknown) => void;
  };
  reset(options?: { gpuProcessGone: boolean }): Promise<void>;
  dispose(): Promise<void>;
  rendererImported(id: number, result: unknown): void;
  rendererReleased(id: number): void;
};

// Only the product window can watch the host. Never expose producer credentials,
// arbitrary Typert endpoint names, or another session's receiver to the page.
export function registerAppCast(
  window: () => BrowserWindow | null,
  resolveSession: (localId: string) => string | null,
) {
  let manager: DshHostManager | undefined;
  let textures: Textures | undefined;
  let localId: string | null = null;
  let watching: string | undefined;
  let epoch = 0;
  let active: AbortController | undefined;
  let retry: NodeJS.Timeout | undefined;
  let items: Capture[] = [];
  const trusted = (e: Pick<IpcMainEvent, 'sender' | 'senderFrame'>) =>
    e.sender === window()?.webContents && e.senderFrame === e.sender.mainFrame;
  function send(kind: string, payload?: unknown) {
    const win = window();
    if (win && !win.isDestroyed() && !win.webContents.isCrashed())
      win.webContents.send('cast:update', epoch, kind, payload);
  }
  function stop() {
    clearTimeout(retry);
    if (active) send('end');
    epoch++;
    active?.abort();
    active = undefined;
    watching = undefined;
    items = [];
  }
  async function follow() {
    stop();
    if (!localId || !manager?.isReady() || !textures) return;
    const id = localId;
    const sessionId = resolveSession(id);
    if (!sessionId) return;
    const client = manager.getClient();
    const lifetime = new AbortController();
    active = lifetime;
    const { signal } = lifetime;
    try {
      const state = await client.callOps<{ enabled: boolean; applied: boolean }>(
        DshOpsAction.GetComputerUseState,
        {},
        signal,
      );
      if (signal.aborted || !state.enabled) return;
      if (!state.applied) throw new Error('Waiting for Computer Use');
      watching = sessionId;
      send('begin', id);
      const windows = async () => {
        for await (const data of client.openStream<Capture[]>(
          'appCast/events',
          { sessionId },
          signal,
        )) {
          if (signal.aborted || resolveSession(id) !== sessionId) return;
          items = data;
          send('windows', data);
        }
      };
      const frames = async () => {
        for await (const event of client.openStream('frameForwarding/events', {}, signal)) {
          if (signal.aborted) return;
          send('frames', event);
        }
      };
      await Promise.race([frames(), windows()]);
    } catch (error) {
      if (!signal.aborted)
        console.warn('[App Cast]', error instanceof Error ? error.message : 'Preview unavailable');
    }
    if (!signal.aborted) {
      stop();
      retry = setTimeout(follow, 2500);
    }
  }

  ipcMain.on('cast:watch', (e, id) => {
    if (!trusted(e) || !(id === null || (typeof id === 'string' && id.length <= 256))) return;
    localId = id;
    void follow();
  });
  ipcMain.on('cast:refresh', e => {
    if (trusted(e)) void follow();
  });
  ipcMain.handle('cast:viewport', async (e, key, rx, viewport) => {
    if (!trusted(e) || typeof rx !== 'string') throw new Error('Invalid App Cast request');
    // Dismissal closes the native channel before the final invisible viewport
    // arrives. This is the same outcome as a disconnected producer.
    const inactive = () => key !== epoch || !items.some(item => item.media?.rx === rx);
    const closed = { applied: false, reason: 'no-producer' };
    if (inactive() || !manager?.isReady()) return closed;
    try {
      return await manager.getClient().call('frameForwarding/viewport', { rx, viewport }, active?.signal);
    } catch (error) {
      if (inactive() || (error instanceof Error && error.message === 'Native channel closed')) return closed;
      throw error;
    }
  });
  ipcMain.on('cast:action', (e, key, action, id) => {
    if (!trusted(e) || key !== epoch || !manager?.isReady() || !items.some(item => item.id === id))
      return;
    if (action !== 'retry' && action !== 'dismiss') return;
    void manager
      ?.getClient()
      .call('appCast/' + action, { id }, active?.signal)
      .catch(console.warn);
  });
  ipcMain.on('dsh-desktop:shared-texture-imported', (e, id, result) => {
    if (trusted(e) && Number.isSafeInteger(id)) textures?.rendererImported(id, result);
  });
  ipcMain.on('dsh-desktop:shared-texture-released', (e, id) => {
    if (trusted(e) && Number.isSafeInteger(id)) textures?.rendererReleased(id);
  });
  app.on('child-process-gone', (_, details) => {
    if (details.type === 'GPU') void textures?.reset({ gpuProcessGone: true }).catch(console.warn);
  });
  return {
    // A new chat can mount before its first native session has been allocated.
    turnStarted(id: string) {
      if (id === localId && watching !== resolveSession(id)) void follow();
    },
    reset() {
      localId = null;
      stop();
      void textures?.reset().catch(console.warn);
    },
    bind(host: DshHostManager, runtime: string) {
      manager = host;
      host.on('phaseChange', follow);
      host.on('connectionChange', follow);
      host.on('castChild', (child: ChildProcess) => {
        const { createDesktopSharedTextures } = require(
          path.join(
            __dirname,
            path.basename(__dirname) === 'dsh' ? '../../..' : '.',
            'appCastBridge.cjs',
          ),
        );
        const presenter: Textures = createDesktopSharedTextures(
          runtime.replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked'),
          () => window() ?? undefined,
        );
        textures = presenter;
        const receive = presenter.channel.attach(child, {
          stopping: () => child.killed || child.exitCode !== null,
          fail: error => console.warn('[App Cast] texture IPC', error.message),
        });
        child.on('message', receive);
        child.once('exit', () => {
          child.off('message', receive);
          if (textures === presenter) {
            stop();
            textures = undefined;
          }
          void presenter.dispose().catch(console.warn);
        });
      });
    },
  };
}
