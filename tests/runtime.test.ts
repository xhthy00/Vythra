import { describe, expect, it, vi, afterEach } from 'vitest'
import { DemoRuntime } from '../src/common/demo'
import { schema } from '../src/shared/cowork/validation'
import { receive, store } from '../src/renderer/store'
import { Slots } from '@vythra/ui-slots'

const send = (prompt: string) => ({
  type: 'send' as const,
  sessionId: crypto.randomUUID(),
  prompt,
  workspace: '',
})
afterEach(() => {
  vi.useRealTimers()
})

describe('local session boundary', () => {
  it('rejects malformed requests and extra privileges', () => {
    expect(schema.safeParse(send('  ')).success).toBe(false)
    expect(schema.safeParse({ ...send('x'), path: 'C:/' }).success).toBe(false)
    expect(schema.parse(send(' ok '))).toMatchObject({ prompt: 'ok' })
  })
  it('binds approvals to one turn and one decision', () => {
    vi.useFakeTimers()
    const engine = new DemoRuntime()
    const cmd = send('审批')
    engine.execute(cmd)
    expect(() => engine.execute(cmd)).toThrow()
    vi.runAllTimers()
    const turn = engine.snapshot()[0].turns[0]
    expect(turn.phase).toBe('approval')
    const reply = { type: 'decide' as const, sessionId: cmd.sessionId, turnId: turn.id, allow: false }
    expect(() => engine.execute({ ...reply, turnId: crypto.randomUUID() })).toThrow()
    engine.execute(reply)
    expect(() => engine.execute(reply)).toThrow()
    vi.runAllTimers()
    expect(engine.snapshot()[0].turns[0].text).toContain('拒绝')
  })
  it('cancels a reconnect without affecting other sessions', () => {
    vi.useFakeTimers()
    const engine = new DemoRuntime()
    const cmd = send('断线')
    engine.execute(cmd)
    engine.execute(send('错误'))
    engine.execute({ type: 'stop', sessionId: cmd.sessionId, turnId: engine.snapshot()[0].turns[0].id })
    vi.runAllTimers()
    expect(engine.snapshot().map((s) => s.turns[0].phase)).toEqual(['cancelled', 'failed'])
  })
  it('ignores stale snapshots and releases subscriptions', () => {
    vi.useFakeTimers()
    const engine = new DemoRuntime()
    const unsub = engine.subscribe(receive)
    const cmd = send('断线')
    engine.execute(cmd)
    const old = engine.snapshot()[0]
    vi.runAllTimers()
    receive(old)
    expect(store.getState().sessions[cmd.sessionId].turns[0].phase).toBe('completed')
    unsub()
    engine.execute(cmd)
    expect(store.getState().sessions[cmd.sessionId].turns).toHaveLength(1)
    engine.dispose()
  })
  it('prevents duplicate slot registration and allows replacement after disposal', () => {
    const slots = new Slots()
    const unregister = slots.register('main', () => null)
    expect(() => slots.register('main', () => null)).toThrow()
    unregister()
    expect(() => slots.register('main', () => null)).not.toThrow()
  })
})
