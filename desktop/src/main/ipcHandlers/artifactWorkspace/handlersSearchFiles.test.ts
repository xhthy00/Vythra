import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, test, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>());

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    },
  },
}));

import { ArtifactWorkspaceIpc, type SearchWorkspaceFilesResponse } from '../../../shared/artifactPreview/blankDocument';
import { type ArtifactWorkspaceHandlerDeps, registerArtifactWorkspaceHandlers } from './handlers';

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
  handlers.clear();
});

describe('artifact workspace search handler', () => {
  test('resolves the workspace from sessionId and rejects requests without a working directory', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vythra-search-handler-'));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, 'src'));
    await fs.writeFile(path.join(root, 'src', 'app.ts'), 'app', 'utf8');

    const deps = {
      capture: () => ({ assertAllowed: () => {} }),
      getSessionCwd: (sessionId: string) => sessionId === 'known-session' ? root : undefined,
      getDefaultCwd: () => undefined,
    } as unknown as ArtifactWorkspaceHandlerDeps;
    registerArtifactWorkspaceHandlers(deps);

    const handler = handlers.get(ArtifactWorkspaceIpc.SearchWorkspaceFiles);
    expect(handler).toBeTypeOf('function');
    const result = await handler!(null, { sessionId: 'known-session', query: 'app', limit: 5 }) as SearchWorkspaceFilesResponse;
    expect(result).toMatchObject({
      success: true,
      entries: [{ relativePath: 'src/app.ts', name: 'app.ts', kind: 'file' }],
      truncated: false,
    });

    const missing = await handler!(null, { query: 'app' }) as SearchWorkspaceFilesResponse;
    expect(missing).toMatchObject({ success: false });
  });
});
