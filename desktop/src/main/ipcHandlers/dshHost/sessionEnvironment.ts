import { execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';

import type { PanelGit, PanelTeamTask } from '../../../shared/dshEngine/sessionTasks';
import { readEnvironmentSnapshot } from '../../conversation/environmentSnapshot';

const exec = promisify(execFile);

// Mirror DSH TeamBoard's visibleTasks and failure row, without forwarding the full projection.
export function panelTeam(raw: unknown): PanelTeamTask[] {
  const team = raw as { enabled?: boolean; tasks?: unknown[]; failure?: string } | undefined;
  if (!team?.enabled || !Array.isArray(team.tasks)) return [];
  const rows: PanelTeamTask[] = [];
  for (const item of team.tasks) {
    const task = item as Record<string, unknown>;
    if (!task || typeof task.id !== 'string' || typeof task.subject !== 'string') continue;
    const { status, description } = task;
    if (status !== 'pending' && status !== 'in_progress' && status !== 'completed') continue;
    const owner = task.ownerName ?? task.ownerId;
    rows.push({
      id: task.id,
      subject: task.subject,
      owner: typeof owner === 'string' ? owner : undefined,
      description: typeof description === 'string' ? description : undefined,
      status: status === 'pending' && !task.ready ? 'blocked' : status,
    });
  }
  if (typeof team.failure === 'string')
    rows.unshift({ id: '__failure__', status: 'attention', subject: team.failure });
  return rows;
}

export async function inspectPanelGit(cwd: string, signal: AbortSignal): Promise<PanelGit | undefined> {
  if (!isAbsolute(cwd) || signal.aborted) return;
  const run = async (...args: string[]) =>
    (
      await exec('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
        cwd,
        signal,
        windowsHide: true,
        timeout: 4000,
        maxBuffer: 2_000_000,
      })
    ).stdout;
  try {
    const [dir, common] = (await run('rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'))
      .trim()
      .split(/\r?\n/);
    const snapshot = await readEnvironmentSnapshot(cwd, { summaryOnly: true, signal });
    if (!snapshot.isGitRepository || signal.aborted) return;
    return {
      branch: snapshot.branch ?? 'HEAD',
      worktree: dir !== common,
      files: snapshot.totalChangedFiles,
      additions: snapshot.added,
      deletions: snapshot.removed,
      statsIncomplete: snapshot.statsIncomplete,
    };
  } catch {
    return undefined;
  }
}
