import { execFile } from 'child_process';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('electron', () => ({ app: { isReady: () => false }, shell: {} }));
vi.mock('child_process', () => ({ execFile: vi.fn() }));

import { getApps_windows } from './shellApps';

const execMock = vi.mocked(execFile);

function replyWith(apps: Array<{ name: string; path: string; isDefault: boolean }>): void {
  execMock.mockImplementation(((...args: unknown[]) => {
    const callback = args[args.length - 1] as (error: Error | null, stdout: string) => void;
    callback(null, JSON.stringify(apps));
  }) as never);
}

afterEach(() => {
  execMock.mockReset();
});

test('the Windows lookup reads the UserChoiceLatest ProgId written by Windows 11 25H2', async () => {
  replyWith([
    { name: 'ima Word Document', path: 'C:\\ima\\ima.copilot.exe', isDefault: false },
    { name: 'DOCX 文档', path: 'C:\\wps\\wps.exe', isDefault: true },
  ]);

  const apps = await getApps_windows('.docx');
  const args = execMock.mock.calls[0]?.[1] as string[];
  const script = args[2];

  expect(script).toContain('UserChoiceLatest\\ProgId');
  expect(script).toContain('$latestChoice.ProgId');
  // The legacy key is still read when a machine has no UserChoiceLatest record.
  expect(script).toContain('UserChoice');
  expect(script).toContain("$defaultProgId = (Get-ItemProperty $ucKey -ErrorAction SilentlyContinue).ProgId");
  // A verified default comes first; an unmarked candidate is never treated as it.
  expect(apps.map(app => [app.name, app.isDefault])).toEqual([
    ['DOCX 文档', true],
    ['ima Word Document', false],
  ]);
});
