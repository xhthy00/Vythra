// Read-only catalog of DSH bundles that declare a Vythra workbench entry.
// Pure Node: no Electron imports, so Vitest exercises every rule directly.
//
// This module never touches the existing plugin list contract. It only reads
// `package.json` files of already-installed bundles under the profile's
// `node_modules`, and returns workbench-specific records.

import * as fs from 'fs';
import * as path from 'path';

import {
  findWorkbenchConflicts,
  hasPackageRootWebClient,
  readWorkbenchDeclaration,
  type VythraWorkbenchDeclaration,
} from '../../../shared/workbench/manifest';
import type {
  WorkbenchApplicationRecord,
  WorkbenchCandidate,
} from '../../../shared/workbench/types';

export type {
  WorkbenchApplicationRecord,
  WorkbenchCandidate,
  WorkbenchLocalizedText,
} from '../../../shared/workbench/types';

const PACKAGE_SEGMENT_PATTERN = /^[A-Za-z0-9._~-]+$/;

/** `@scope/name` or `name`, with no segment that could escape the root. */
function isSafePackageName(packageName: unknown): packageName is string {
  if (typeof packageName !== 'string' || packageName.length === 0) return false;
  const segments = packageName.split('/');
  if (segments.length > 2) return false;
  return segments.every((segment, index) => {
    const name = index === 0 && segment.startsWith('@') ? segment.slice(1) : segment;
    return name.length > 0
      && name !== '.'
      && name !== '..'
      && PACKAGE_SEGMENT_PATTERN.test(name);
  });
}

/**
 * Resolves `<profileDir>/node_modules/<packageName>` and refuses anything that
 * could escape that root. Package names come from DSH and the profile
 * manifest, so this is a containment guard rather than a trust decision.
 */
export function resolveInstalledPackageDir(profileDir: string, packageName: string): string | null {
  if (!isSafePackageName(packageName)) return null;
  const root = path.resolve(profileDir, 'node_modules');
  const dir = path.resolve(root, ...packageName.split('/'));
  if (dir !== root && !dir.startsWith(root + path.sep)) return null;
  return dir;
}

function readPackageManifest(dir: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Builds the workbench catalog from installed bundle candidates.
 *
 * Bundles without a `vythra.workbench` block are dropped, so the existing
 * plugin list and its consumers never see them. A malformed declaration is
 * reported as an unusable record instead of failing the whole catalog.
 */
export function buildWorkbenchApplications(options: {
  candidates: readonly WorkbenchCandidate[];
  profileDir: string;
}): WorkbenchApplicationRecord[] {
  const records: WorkbenchApplicationRecord[] = [];

  for (const candidate of options.candidates) {
    const dir = resolveInstalledPackageDir(options.profileDir, candidate.packageName);
    if (!dir) continue;
    const manifest = readPackageManifest(dir);
    if (!manifest) continue;

    const result = readWorkbenchDeclaration(manifest);
    if (result.kind === 'absent') continue;

    const record: WorkbenchApplicationRecord = {
      packageName: candidate.packageName,
      enabled: candidate.enabled,
      ...(candidate.version ? { version: candidate.version } : {}),
      ...(candidate.title ? { title: candidate.title } : {}),
      ...(candidate.description ? { description: candidate.description } : {}),
      ...(candidate.icon ? { icon: candidate.icon } : {}),
      ...(candidate.pluginErrorCode ? { pluginErrorCode: candidate.pluginErrorCode } : {}),
    };

    if (result.kind === 'invalid') {
      records.push({ ...record, issue: result.issue });
      continue;
    }

    const declaration = result.declaration;
    if (declaration.panelKey && !hasPackageRootWebClient(manifest)) {
      records.push({ ...record, declaration, issue: { code: 'client-entry-unsupported', field: 'client' } });
      continue;
    }

    records.push({ ...record, declaration });
  }

  const conflicts = findWorkbenchConflicts(
    records
      .filter((record): record is WorkbenchApplicationRecord & { declaration: VythraWorkbenchDeclaration } => !!record.declaration)
      .map(record => ({
        packageName: record.packageName,
        declaration: record.declaration,
        hasIssue: !!record.issue,
      })),
  );
  for (const record of records) {
    const conflict = conflicts.get(record.packageName);
    if (conflict) record.issue = conflict;
  }

  return records.sort((a, b) => a.packageName.localeCompare(b.packageName));
}
