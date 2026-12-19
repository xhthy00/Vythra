import type { WorkspaceFileMatch } from '../../../shared/artifactPreview/blankDocument';
import { filterSkillsForAgent, type SkillPickerAgentScope } from '../../services/skillPickerOrder';
import type { Skill } from '../../types/skill';
import { filterMediaLabels, type MediaLabel, MediaMentionType } from './mediaMentionUtils';

export interface SkillTriggerCandidate {
  id: string;
  kind: 'skill';
  label: string;
  description: string;
  alias: string;
  skill: Skill;
  insertText: string;
}

export interface MediaTriggerCandidate {
  id: string;
  kind: 'media';
  label: string;
  description: string;
  media: MediaLabel;
  icon: 'image' | 'video' | 'audio';
  insertText: string;
}

export interface FileTriggerCandidate {
  id: string;
  kind: 'file' | 'directory';
  label: string;
  description?: string;
  file: WorkspaceFileMatch;
}

export type ComposerTriggerCandidate =
  | SkillTriggerCandidate
  | MediaTriggerCandidate
  | FileTriggerCandidate;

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

function skillNameScore(value: string, query: string): number | null {
  const normalized = value.toLowerCase();
  if (normalized === query) return 0;
  if (normalized.startsWith(query)) return 10 + normalized.length - query.length;
  const index = normalized.indexOf(query);
  if (index !== -1) return 40 + index * 2 + normalized.length - query.length;
  const gap = subsequenceGap(normalized, query);
  if (gap !== null) return 100 + gap + normalized.length - query.length;
  return null;
}

export function buildSkillTriggerCandidates(
  skills: readonly Skill[],
  agent: SkillPickerAgentScope | null | undefined,
  rawQuery: string,
  getLabel: (skill: Skill) => string,
  getDescription: (skill: Skill) => string,
): SkillTriggerCandidate[] {
  const query = rawQuery.trim().toLowerCase();
  const scoped = filterSkillsForAgent(skills, agent).filter(skill =>
    skill.enabled
    && skill.userInvocable !== false
    && skill.loadIssue === undefined
  );
  const rows = scoped.map((skill, order) => {
    const label = getLabel(skill);
    const scores = [skill.id, skill.name, label]
      .map(value => skillNameScore(value, query))
      .filter((score): score is number => score !== null);
    return {
      order,
      score: scores.length > 0 ? Math.min(...scores) : null,
      candidate: {
        id: `skill:${skill.id}`,
        kind: 'skill' as const,
        label,
        description: getDescription(skill),
        alias: `/${skill.id}`,
        skill,
        insertText: `/${skill.id} `,
      },
    };
  });
  if (!query) return rows.map(row => row.candidate);
  return rows
    .filter((row): row is typeof row & { score: number } => row.score !== null)
    .sort((left, right) => left.score - right.score || left.order - right.order)
    .map(row => row.candidate);
}

export function buildMediaTriggerCandidates(
  labels: readonly MediaLabel[],
  query: string,
): MediaTriggerCandidate[] {
  return filterMediaLabels([...labels], query).map(item => ({
    id: `media:${item.mediaType}:${item.index}:${item.attachment.path}`,
    kind: 'media',
    label: item.label,
    description: item.attachment.name,
    media: item,
    icon: item.mediaType === MediaMentionType.Image
      ? 'image'
      : item.mediaType === MediaMentionType.Video ? 'video' : 'audio',
    insertText: `@${item.label} `,
  }));
}

export function buildFileTriggerCandidates(entries: readonly WorkspaceFileMatch[]): FileTriggerCandidate[] {
  return entries.map(entry => ({
    id: `${entry.kind}:${entry.relativePath}`,
    kind: entry.kind === 'directory' ? 'directory' : 'file',
    label: entry.name,
    ...(entry.relativePath !== entry.name ? { description: entry.relativePath } : {}),
    file: entry,
  }));
}
