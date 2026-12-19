import { expect,test } from 'vitest';

import { inspectPanelGit,panelTeam } from './sessionEnvironment';

test('uses the native team projection and omits disabled or deleted tasks', () => {
  const tasks = [
    { id: 'old', subject: 'gone', status: 'deleted' },
    { id: '1', subject: 'waiting', status: 'pending', ready: false, ownerName: 'A', secret: 'hidden' },
  ];
  expect(panelTeam({ enabled: false, tasks })).toEqual([]);
  const rows = panelTeam({ enabled: true, tasks, failure: 'board failure' });
  expect(rows.map(t => t.status)).toEqual(['attention', 'blocked']);
  expect(rows[1].owner).toBe('A');
  expect(JSON.stringify(rows)).not.toContain('hidden');
});
test('does not inspect a relative or canceled workspace', async () => {
  expect(await inspectPanelGit('.', new AbortController().signal)).toBeUndefined();
  expect(await inspectPanelGit(process.cwd(), AbortSignal.abort())).toBeUndefined();
});
