import fs from 'node:fs/promises';
import path from 'node:path';

import {
  WorkspaceDirectoryEntryKind,
  type WorkspaceFileMatch,
} from '../../../shared/artifactPreview/blankDocument';

export const WORKSPACE_FILE_SEARCH_MAX_RESULTS = 20;
export const WORKSPACE_FILE_INDEX_MAX_ENTRIES = 50_000;

const DEFAULT_EXCLUDED_DIRECTORIES = [
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  'target',
  '.next',
  '.nuxt',
  '.turbo',
  '.venv',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.gradle',
];
const IGNORED_FILE_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
const EXCLUDED_DIRECTORY_SET = new Set(DEFAULT_EXCLUDED_DIRECTORIES.map(name => name.toLowerCase()));

interface WorkspaceFileIndex {
  rootPath: string;
  entries: WorkspaceFileMatch[];
  truncated: boolean;
  builtAt: number;
}

export interface WorkspaceFileSearchOptions {
  limit?: number;
  maxEntries?: number;
  ttlMs?: number;
  assertAllowed?: (filePath: string) => void;
}

function normalizeQuery(rawQuery: string): string {
  return rawQuery.trim().replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+/, '');
}

function isInsideRoot(rootPath: string, candidatePath: string): boolean {
  const relative = path.relative(rootPath, candidatePath);
  return relative === ''
    || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function toRelativePath(rootPath: string, fullPath: string): string {
  return path.relative(rootPath, fullPath).split(path.sep).join('/');
}

function subsequenceGap(value: string, query: string): number | null {
  let from = 0;
  let gap = 0;
  for (const char of query) {
    const index = value.indexOf(char, from);
    if (index === -1) return null;
    gap += index - from;
    from = index + 1;
  }
  return gap;
}

function fieldMatchScore(value: string, query: string): number | null {
  if (value === query) return 0;
  if (value.startsWith(query)) return 10 + value.length - query.length;
  const index = value.indexOf(query);
  if (index !== -1) return 40 + index * 2 + value.length - query.length;
  const gap = subsequenceGap(value, query);
  if (gap !== null) return 100 + gap + value.length - query.length;
  return null;
}

export function scoreWorkspaceFileMatch(entry: WorkspaceFileMatch, rawQuery: string): number | null {
  const query = normalizeQuery(rawQuery).toLowerCase();
  const depth = entry.relativePath.split('/').length;
  if (!query) return depth * 10 + entry.name.length + (entry.kind === WorkspaceDirectoryEntryKind.Directory ? 0 : 1);

  const nameScore = fieldMatchScore(entry.name.toLowerCase(), query);
  const pathScore = fieldMatchScore(entry.relativePath.toLowerCase(), query);
  if (nameScore === null && pathScore === null) return null;
  const score = Math.min(nameScore ?? Number.POSITIVE_INFINITY, pathScore ?? Number.POSITIVE_INFINITY);
  return score - (entry.kind === WorkspaceDirectoryEntryKind.Directory ? 1 : 0);
}

function compareMatches(
  left: { entry: WorkspaceFileMatch; score: number },
  right: { entry: WorkspaceFileMatch; score: number },
): number {
  return left.score - right.score || left.entry.relativePath.localeCompare(right.entry.relativePath);
}

function shouldIndexEntry(name: string, isDirectory: boolean, excludedDirectories: Set<string>): boolean {
  const lower = name.toLowerCase();
  if (IGNORED_FILE_NAMES.has(lower)) return false;
  return !(isDirectory && excludedDirectories.has(lower));
}

async function listDirectoryEntries(
  rootPath: string,
  directoryPath: string,
  assertAllowed?: (filePath: string) => void,
): Promise<WorkspaceFileMatch[]> {
  if (!isInsideRoot(rootPath, directoryPath)) return [];
  assertAllowed?.(directoryPath);
  let dirents;
  try {
    dirents = await fs.readdir(directoryPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const entries: WorkspaceFileMatch[] = [];
  for (const dirent of dirents) {
    if (dirent.isSymbolicLink()) continue;
    const isDirectory = dirent.isDirectory();
    if (!isDirectory && !dirent.isFile()) continue;
    if (!shouldIndexEntry(dirent.name, isDirectory, EXCLUDED_DIRECTORY_SET)) continue;
    const fullPath = path.join(directoryPath, dirent.name);
    if (!isInsideRoot(rootPath, fullPath)) continue;
    try {
      assertAllowed?.(fullPath);
    } catch {
      continue;
    }
    entries.push({
      relativePath: toRelativePath(rootPath, fullPath),
      name: dirent.name,
      kind: isDirectory ? WorkspaceDirectoryEntryKind.Directory : WorkspaceDirectoryEntryKind.File,
    });
  }
  return entries;
}

async function resolveContainedDirectory(
  rootPath: string,
  relativeDirectory: string,
  assertAllowed?: (filePath: string) => void,
): Promise<string | null> {
  let current = rootPath;
  for (const segment of relativeDirectory.split('/').filter(part => part.length > 0 && part !== '.')) {
    current = path.join(current, segment);
    if (!isInsideRoot(rootPath, current)) return null;
    assertAllowed?.(current);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) return null;
    } catch {
      return null;
    }
  }
  return current;
}

export class WorkspaceFileSearcher {
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly cache = new Map<string, WorkspaceFileIndex>();
  private readonly inflight = new Map<string, Promise<WorkspaceFileIndex>>();

  constructor(options: { maxEntries?: number; ttlMs?: number } = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? WORKSPACE_FILE_INDEX_MAX_ENTRIES);
    this.ttlMs = options.ttlMs ?? 1_500;
  }

  invalidate(rootPath?: string): void {
    if (rootPath === undefined) this.cache.clear();
    else this.cache.delete(path.resolve(rootPath));
  }

  private async buildIndex(rootPath: string, assertAllowed?: (filePath: string) => void): Promise<WorkspaceFileIndex> {
    const entries: WorkspaceFileMatch[] = [];
    const queue: string[] = [rootPath];
    let truncated = false;

    outer: while (queue.length > 0) {
      const directory = queue.shift()!;
      assertAllowed?.(directory);
      let dirents;
      try {
        dirents = await fs.readdir(directory, { withFileTypes: true });
      } catch (error) {
        if (directory === rootPath) throw error;
        continue;
      }
      dirents.sort((left, right) => left.name.localeCompare(right.name));
      for (const dirent of dirents) {
        if (dirent.isSymbolicLink()) continue;
        const isDirectory = dirent.isDirectory();
        if (!isDirectory && !dirent.isFile()) continue;
        if (!shouldIndexEntry(dirent.name, isDirectory, EXCLUDED_DIRECTORY_SET)) continue;
        const fullPath = path.join(directory, dirent.name);
        if (!isInsideRoot(rootPath, fullPath)) continue;
        try {
          assertAllowed?.(fullPath);
        } catch {
          continue;
        }
        if (entries.length >= this.maxEntries) {
          truncated = true;
          break outer;
        }
        entries.push({
          relativePath: toRelativePath(rootPath, fullPath),
          name: dirent.name,
          kind: isDirectory ? WorkspaceDirectoryEntryKind.Directory : WorkspaceDirectoryEntryKind.File,
        });
        if (isDirectory) queue.push(fullPath);
      }
    }

    return { rootPath, entries, truncated, builtAt: Date.now() };
  }

  private async getIndex(rootPath: string, assertAllowed?: (filePath: string) => void): Promise<WorkspaceFileIndex> {
    const cached = this.cache.get(rootPath);
    if (cached && Date.now() - cached.builtAt < this.ttlMs) return cached;

    let pending = this.inflight.get(rootPath);
    if (!pending) {
      pending = this.buildIndex(rootPath, assertAllowed).then(index => {
        this.cache.set(rootPath, index);
        return index;
      }).finally(() => {
        this.inflight.delete(rootPath);
      });
      this.inflight.set(rootPath, pending);
    }
    return pending;
  }

  private async searchDirectory(
    rootPath: string,
    directoryPart: string,
    fragment: string,
    limit: number,
    assertAllowed?: (filePath: string) => void,
  ): Promise<{ entries: WorkspaceFileMatch[]; truncated: boolean }> {
    const directoryPath = await resolveContainedDirectory(rootPath, directoryPart, assertAllowed);
    if (!directoryPath) return { entries: [], truncated: false };
    const entries = await listDirectoryEntries(rootPath, directoryPath, assertAllowed);
    const ranked = entries
      .map(entry => ({ entry, score: scoreWorkspaceFileMatch(entry, fragment) }))
      .filter((item): item is { entry: WorkspaceFileMatch; score: number } => item.score !== null)
      .sort(compareMatches);
    return {
      entries: ranked.slice(0, limit).map(item => item.entry),
      truncated: ranked.length > limit,
    };
  }

  async search(
    rootDirectory: string,
    rawQuery: string,
    options: Omit<WorkspaceFileSearchOptions, 'maxEntries' | 'ttlMs'> = {},
  ): Promise<{ rootPath: string; entries: WorkspaceFileMatch[]; truncated: boolean }> {
    const rootPath = path.resolve(rootDirectory);
    const requestedLimit = Number.isFinite(options.limit)
      ? Math.trunc(options.limit!)
      : WORKSPACE_FILE_SEARCH_MAX_RESULTS;
    const limit = Math.min(
      WORKSPACE_FILE_SEARCH_MAX_RESULTS,
      Math.max(1, requestedLimit),
    );
    const normalizedRaw = rawQuery.trim().replace(/\\/g, '/');
    const normalized = normalizeQuery(rawQuery);

    if (normalizedRaw.includes('/')) {
      const slash = normalizedRaw.lastIndexOf('/');
      const directoryPart = normalizedRaw.slice(0, slash).replace(/^\.\/+/, '').replace(/^\/+/, '');
      const fragment = normalizedRaw.slice(slash + 1);
      const result = await this.searchDirectory(rootPath, directoryPart, fragment, limit, options.assertAllowed);
      return { rootPath, ...result };
    }

    const index = await this.getIndex(rootPath, options.assertAllowed);
    const ranked = index.entries
      .map(entry => ({ entry, score: scoreWorkspaceFileMatch(entry, normalized) }))
      .filter((item): item is { entry: WorkspaceFileMatch; score: number } => item.score !== null)
      .filter(item => {
        try {
          options.assertAllowed?.(path.join(rootPath, ...item.entry.relativePath.split('/')));
          return true;
        } catch {
          return false;
        }
      })
      .sort(compareMatches);
    const entries = ranked.slice(0, limit).map(item => item.entry);
    return { rootPath, entries, truncated: index.truncated || ranked.length > limit };
  }
}
