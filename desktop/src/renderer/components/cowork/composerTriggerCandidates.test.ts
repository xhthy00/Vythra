import { describe, expect, test } from 'vitest';

import type { Skill } from '../../types/skill';
import {
  buildFileTriggerCandidates,
  buildMediaTriggerCandidates,
  buildSkillTriggerCandidates,
} from './composerTriggerCandidates';
import { type MediaLabel,MediaMentionType } from './mediaMentionUtils';

function skill(overrides: Partial<Skill> & Pick<Skill, 'id' | 'name'>): Skill {
  return {
    description: '',
    enabled: true,
    isOfficial: false,
    isBuiltIn: false,
    updatedAt: 0,
    prompt: '',
    skillPath: `/skills/${overrides.id}/SKILL.md`,
    modelInvocable: true,
    userInvocable: true,
    ...overrides,
  };
}

const skills: Skill[] = [
  skill({ id: 'docx', name: 'docx' }),
  skill({ id: 'semantic', name: 'semantic', description: '语义查询描述' }),
  skill({ id: 'disabled', name: 'disabled', enabled: false }),
  skill({ id: 'hidden', name: 'hidden', userInvocable: false }),
  skill({ id: 'broken', name: 'broken', loadIssue: 'missing_description' }),
  skill({ id: 'report-helper', name: 'report-helper' }),
];

const label = (item: Skill) => item.id === 'semantic' ? '语义查询' : item.name;
const description = (item: Skill) => item.description || item.name;

describe('skill trigger candidates', () => {
  test('uses user invocability rather than model invocability and skips unusable skills', () => {
    const candidates = buildSkillTriggerCandidates(
      skills, null, '', label, description,
    );
    expect(candidates.map(item => item.skill.id)).toEqual(['docx', 'semantic', 'report-helper']);
    expect(candidates.find(item => item.skill.id === 'semantic')?.insertText).toBe('/semantic ');
    expect(candidates.find(item => item.skill.id === 'semantic')?.label).toBe('语义查询');
  });

  test('respects the active agent allowlist', () => {
    const candidates = buildSkillTriggerCandidates(
      skills, { id: 'expert', skillIds: ['semantic'] }, '', label, description,
    );
    expect(candidates.map(item => item.skill.id)).toEqual(['semantic']);
  });

  test('ranks by id, name or localized label and keeps the source order on ties', () => {
    expect(buildSkillTriggerCandidates(skills, null, 'sem', label, description).map(item => item.skill.id))
      .toEqual(['semantic']);
    expect(buildSkillTriggerCandidates(skills, null, '语义', label, description).map(item => item.skill.id))
      .toEqual(['semantic']);
    expect(buildSkillTriggerCandidates(skills, null, 'report', label, description).map(item => item.skill.id))
      .toEqual(['report-helper']);
    expect(buildSkillTriggerCandidates(skills, null, 'xyz', label, description)).toEqual([]);
  });
});

describe('media and file trigger candidates', () => {
  const media: MediaLabel[] = [
    {
      attachment: { path: '/tmp/report.png', name: 'report.png', isImage: true },
      label: '图片1', mediaType: MediaMentionType.Image, index: 1,
    },
    {
      attachment: { path: '/tmp/demo.mp4', name: 'demo.mp4' },
      label: '视频1', mediaType: MediaMentionType.Video, index: 1,
    },
  ];

  test('filters media by label or filename and keeps media labels unchanged', () => {
    const image = buildMediaTriggerCandidates(media, 'report');
    expect(image).toHaveLength(1);
    expect(image[0]).toMatchObject({ kind: 'media', label: '图片1', description: 'report.png', icon: 'image', insertText: '@图片1 ' });
    expect(buildMediaTriggerCandidates(media, '视频')[0]).toMatchObject({ icon: 'video', insertText: '@视频1 ' });
  });

  test('maps workspace entries to file and folder candidates', () => {
    const candidates = buildFileTriggerCandidates([
      { relativePath: 'docs', name: 'docs', kind: 'directory' },
      { relativePath: 'docs/report.md', name: 'report.md', kind: 'file' },
    ]);
    expect(candidates.map(item => item.kind)).toEqual(['directory', 'file']);
    expect(candidates[0].description).toBeUndefined();
    expect(candidates[1]).toMatchObject({ label: 'report.md', description: 'docs/report.md' });
  });
});
