import { afterEach, describe, expect, test, vi } from 'vitest';

import { SessionTitleGenerator } from './sessionTitleGenerator';
import type { GenerateSessionTitleRequest } from '../../common/sessionTitle';

const sessionId = '11111111-1111-4111-8111-111111111111';
const request = { sessionId, text: '帮我修复登录失败', expectedTitle: '帮我修复登录失败' };
const title = '修复登录失败';

function setup() {
  let accountKey: string | null = 'account:1';
  let session: { title: string } | null = { title: request.expectedTitle };
  const requestTitle = vi.fn<(input: GenerateSessionTitleRequest, signal: AbortSignal) => Promise<string | null>>()
    .mockResolvedValue(title);
  const setTitle = vi.fn((_id: string, title: string) => { if (session) session.title = title; });
  const generator = new SessionTitleGenerator({
    getAccountKey: () => accountKey,
    getSession: () => session,
    requestTitle,
    setTitle,
  });
  return {
    generator, requestTitle, setTitle,
    setSession: (value: typeof session) => { session = value; },
    setAccountKey: (value: typeof accountKey) => { accountKey = value; },
  };
}

afterEach(() => vi.useRealTimers());

describe('optional session titles', () => {
  test('requests one DSH title and persists the successful result', async () => {
    const { generator, requestTitle, setTitle } = setup();
    expect(await generator.generate(request)).toBe(title);
    expect(requestTitle).toHaveBeenCalledExactlyOnceWith(request, expect.any(AbortSignal));
    expect(setTitle).toHaveBeenCalledWith(sessionId, title);
  });

  test('skips logged out, empty, too-long, deleted and already renamed sessions', async () => {
    const fixture = setup();
    expect(await fixture.generator.generate({ ...request, text: '' })).toBeNull();
    expect(await fixture.generator.generate({ ...request, text: '😀'.repeat(1001) })).toBeNull();
    fixture.setSession({ title: 'custom title' });
    expect(await fixture.generator.generate(request)).toBeNull();
    fixture.setSession(null);
    expect(await fixture.generator.generate(request)).toBeNull();
    fixture.setAccountKey(null);
    expect(await fixture.generator.generate(request)).toBeNull();
    expect(fixture.requestTitle).not.toHaveBeenCalled();
  });

  test('silently keeps the existing title when DSH is unavailable', async () => {
    const { generator, requestTitle, setTitle } = setup();
    requestTitle.mockRejectedValue(new Error('DSH unavailable'));
    expect(await generator.generate(request)).toBeNull();
    expect(requestTitle).toHaveBeenCalledTimes(1);
    expect(setTitle).not.toHaveBeenCalled();
  });

  test.each([
    null,
    '',
    '字'.repeat(51),
    'line\nline',
    'bad\u0000title',
  ])('rejects unsuccessful or malformed title responses', async (body) => {
    const { generator, requestTitle, setTitle } = setup();
    requestTitle.mockResolvedValue(body);
    expect(await generator.generate(request)).toBeNull();
    expect(requestTitle).toHaveBeenCalledTimes(1);
    expect(setTitle).not.toHaveBeenCalled();
  });

  test.each(['rename', 'delete', 'logout', 'switch', 'same-title-rename'] as const)(
    'discards a late response after %s', async (operation) => {
      const fixture = setup();
      let finish!: (response: string) => void;
      fixture.requestTitle.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
      const pending = fixture.generator.generate(request);
      expect(await fixture.generator.generate(request)).toBeNull();
      if (operation === 'rename') fixture.setSession({ title: 'my title' });
      if (operation === 'delete') fixture.setSession(null);
      if (operation === 'logout') fixture.setAccountKey(null);
      if (operation === 'switch') fixture.setAccountKey('account:2');
      if (operation === 'same-title-rename') fixture.generator.cancel(sessionId);
      finish(title);
      expect(await pending).toBeNull();
      expect(fixture.requestTitle).toHaveBeenCalledTimes(1);
      expect(fixture.setTitle).not.toHaveBeenCalled();
    },
  );

  test('aborts after five seconds and never retries', async () => {
    vi.useFakeTimers();
    const { generator, requestTitle, setTitle } = setup();
    requestTitle.mockImplementation((_input, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    }));
    const pending = generator.generate(request);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toBeNull();
    expect(requestTitle).toHaveBeenCalledTimes(1);
    expect(setTitle).not.toHaveBeenCalled();
  });
});
