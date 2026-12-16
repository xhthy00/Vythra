import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import { watchTasks } from './sessionTasks';
import type { DshTypertClient } from '../../libs/dsh/dshTypertClient';
import type { SessionTaskUpdate } from '../../../shared/dshEngine/sessionTasks';

function mount() {
  const events = new EventEmitter();
  let allowed = true;
  const running = { owner: 'native', id: 'job', label: 'build', startedAt: 12, status: 'running', output: { total: 80_000 } };
  const openStream = vi.fn(async function* (name: string, _args: unknown, signal: AbortSignal) {
    if (name === 'job/list') {
      yield { type: 'rows', jobs: [running, { ...running, id: 'other', owner: 'other' },
        { ...running, id: 'global', owner: undefined }, { ...running, id: 'done', status: 'completed' }] };
    } else {
      yield { type: 'output', chunks: [{ text: '\x1b[32mReady\x1b[m' }, { text: 'warning', channel: 'stderr' }] };
    }
    await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
  });
  const call = vi.fn(async () => ({ outcome: 'requested' }));
  const getSessionProjections = vi.fn(async () => ({ values: { todos: [{ content: 'old', status: 'pending' }] } }));
  const updates: SessionTaskUpdate[] = [];
  const watch = watchTasks({
    events, nativeId: 'native', active: () => allowed,
    client: { openStream, call, getSessionProjections } as unknown as DshTypertClient,
  }, update => updates.push(update));
  return { events, openStream, updates, call, watch, revoke: () => { allowed = false; } };
}

test('restores the projection, clears on a new turn, and detaches from both streams', async () => {
  const { events, openStream, updates, watch } = mount();
  await vi.waitFor(() => expect(updates).toHaveLength(2));
  expect(updates).toContainEqual({ type: 'todos', todos: [{ content: 'old', status: 'pending' }] });
  events.emit('sessionTodos', 'native', null);
  expect(updates.at(-1)).toEqual({ type: 'todos', todos: [] });
  expect(openStream).toHaveBeenCalledTimes(1);
  watch.selectJob('job');
  await vi.waitFor(() => expect(updates.at(-1)?.type).toBe('output'));
  expect(openStream.mock.calls[1][1]).toEqual({ request: { sessionId: 'native', jobId: 'job', from: 56000 } });
  expect(updates.at(-1)).toMatchObject({ truncated: true, chunks: [{ text: 'Ready', stderr: false }, { text: 'warning', stderr: true }] });
  watch.selectJob(null);
  expect(openStream.mock.calls[1][2].aborted).toBe(true);
  expect(openStream.mock.calls[0][2].aborted).toBe(false);
  watch.dispose();
  expect(openStream.mock.calls[0][2].aborted).toBe(true);
  expect(events.listenerCount('sessionTodos')).toBe(0);
});

test('does not replace a new plan with a late projection or another session’s updates', async () => {
  const { events, updates, watch } = mount();
  events.emit('sessionTodos', 'native', [{ content: 'new', status: 'in_progress' }]);
  events.emit('sessionTodos', 'other', null);
  await vi.waitFor(() => expect(updates.some(u => u.type === 'jobs')).toBe(true));
  expect(updates.filter(u => u.type === 'todos')).toEqual([{ type: 'todos', todos: [{ content: 'new', status: 'in_progress' }] }]);
  watch.dispose();
});

test('switching jobs cancels the first log stream without stopping either job', async () => {
  const { watch, call, updates, openStream } = mount();
  await vi.waitFor(() => expect(updates).toHaveLength(2));
  watch.selectJob('job');
  watch.selectJob('done');
  await vi.waitFor(() => expect(updates.at(-1)?.type).toBe('output'));
  expect(updates.filter(update => update.type === 'output')).toMatchObject([{ jobId: 'done' }]);
  expect(openStream.mock.calls[1][2].aborted).toBe(true);
  expect(openStream.mock.calls[2][2].aborted).toBe(false);
  expect(call).not.toHaveBeenCalled();
  watch.dispose();
  expect(openStream.mock.calls[2][2].aborted).toBe(true);
});

test('only exposes owned jobs, fences stop requests and rechecks access after account changes', async () => {
  const { watch, call, updates, openStream, revoke } = mount();
  await vi.waitFor(() => expect(updates).toHaveLength(2));
  expect(updates.find(u => u.type === 'jobs')).toMatchObject({ jobs: [{ id: 'job' }, { id: 'done' }] });
  watch.selectJob('global');
  watch.selectJob('other');
  expect(openStream).toHaveBeenCalledTimes(1);
  for (const id of ['other', 'global', 'done']) expect(await watch.stopJob(id)).toBe(false);
  expect(await watch.stopJob('job')).toBe(true);
  expect(call.mock.calls[0]).toMatchObject(['job/kill', { request: { sessionId: 'native', jobId: 'job' } }, expect.anything()]);
  revoke();
  expect(await watch.stopJob('job')).toBe(false);
  expect(call).toHaveBeenCalledTimes(1);
  watch.dispose();
});
