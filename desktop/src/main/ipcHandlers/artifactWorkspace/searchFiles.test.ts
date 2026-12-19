import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';

import { WorkspaceFileSearcher } from './searchFiles';

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

async function fixture(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vythra-file-search-'));
  tempDirs.push(root);
  await fs.mkdir(path.join(root, 'src', 'nested'), { recursive: true });
  await fs.mkdir(path.join(root, 'docs', 'sub'), { recursive: true });
  await fs.mkdir(path.join(root, 'node_modules', 'pkg'), { recursive: true });
  await fs.mkdir(path.join(root, 'dist'), { recursive: true });
  await fs.mkdir(path.join(root, '.git'), { recursive: true });
  await fs.writeFile(path.join(root, 'src', 'app.ts'), 'app', 'utf8');
  await fs.writeFile(path.join(root, 'src', 'nested', 'deep.ts'), 'deep', 'utf8');
  await fs.writeFile(path.join(root, 'docs', 'report final.md'), 'report', 'utf8');
  await fs.writeFile(path.join(root, 'docs', 'sub', 'guide.md'), 'guide', 'utf8');
  await fs.writeFile(path.join(root, 'node_modules', 'pkg', 'index.js'), 'ignored', 'utf8');
  await fs.writeFile(path.join(root, 'dist', 'bundle.js'), 'ignored', 'utf8');
  await fs.writeFile(path.join(root, '.git', 'config'), 'ignored', 'utf8');
  await fs.writeFile(path.join(root, 'README.md'), 'readme', 'utf8');
  return root;
}

describe('WorkspaceFileSearcher', () => {
  test('builds a bounded workspace-relative index and ignores excluded directories', async () => {
    const root = await fixture();
    const searcher = new WorkspaceFileSearcher({ ttlMs: 0 });
    const result = await searcher.search(root, '');
    const paths = result.entries.map(entry => entry.relativePath);
    expect(paths).toContain('src');
    expect(paths).toContain('src/app.ts');
    expect(paths).toContain('docs/report final.md');
    expect(paths).not.toContain('node_modules');
    expect(paths).not.toContain('node_modules/pkg/index.js');
    expect(paths).not.toContain('dist/bundle.js');
    expect(paths).not.toContain('.git/config');
    expect(paths.some(p => p.includes('\\'))).toBe(false);
    expect(paths.indexOf('README.md')).toBeLessThan(paths.indexOf('src/nested/deep.ts'));
  });

  test('ranks exact/prefix names before deeper fuzzy matches and respects the result limit', async () => {
    const root = await fixture();
    const searcher = new WorkspaceFileSearcher({ ttlMs: 0 });
    expect((await searcher.search(root, 'app')).entries.map(entry => entry.relativePath))
      .toEqual(['src/app.ts']);
    expect((await searcher.search(root, 'report final')).entries[0].relativePath)
      .toBe('docs/report final.md');
    const limited = await searcher.search(root, '', { limit: 2 });
    expect(limited.entries).toHaveLength(2);
    expect(limited.truncated).toBe(true);
  });

  test('lists directory children live for path queries and allows folder descent', async () => {
    const root = await fixture();
    const searcher = new WorkspaceFileSearcher({ ttlMs: 0 });
    const rootChildren = await searcher.search(root, 'src/');
    expect(rootChildren.entries.map(entry => entry.relativePath))
      .toEqual(['src/nested', 'src/app.ts']);
    const nested = await searcher.search(root, 'src/ne');
    expect(nested.entries.map(entry => entry.name)).toEqual(['nested']);
    await fs.writeFile(path.join(root, 'src', 'new-file.ts'), 'new', 'utf8');
    expect((await searcher.search(root, 'src/new')).entries.map(entry => entry.relativePath))
      .toEqual(['src/new-file.ts']);
  });

  test('rejects traversal queries, avoids symlinked directories and honors masks', async () => {
    const root = await fixture();
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'vythra-outside-'));
    tempDirs.push(outside);
    await fs.writeFile(path.join(outside, 'secret.txt'), 'secret', 'utf8');
    let linked = true;
    try {
      await fs.symlink(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch {
      linked = false;
    }
    const searcher = new WorkspaceFileSearcher({ ttlMs: 0 });
    expect((await searcher.search(root, '../outside')).entries).toEqual([]);
    expect((await searcher.search(root, 'linked/')).entries).toEqual([]);
    if (linked) expect((await searcher.search(root, 'secret')).entries).toEqual([]);

    const masked = await searcher.search(root, 'app', {
      assertAllowed: filePath => {
        if (filePath.replace(/\\/g, '/').endsWith('/src/app.ts')) throw new Error('blocked');
      },
    });
    expect(masked.entries).toEqual([]);
  });

  test('caps the index and reports truncation', async () => {
    const root = await fixture();
    const searcher = new WorkspaceFileSearcher({ maxEntries: 2, ttlMs: 0 });
    const result = await searcher.search(root, '');
    expect(result.entries.length).toBe(2);
    expect(result.truncated).toBe(true);
  });
});
