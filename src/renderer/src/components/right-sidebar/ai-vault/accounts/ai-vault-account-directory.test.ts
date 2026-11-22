import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeRpcSubscriptionHandlers } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { readSessionAccount, subscribeSessionAccount } from './ai-vault-account-directory'

const streams = vi.hoisted((): RuntimeRpcSubscriptionHandlers[] => [])

vi.mock('@/runtime/rpc/subscriptions/runtime-rpc-subscribe', () => ({
  subscribeRuntimeRpc: vi.fn(
    async (_target: unknown, _method: string, _params: unknown, handlers) => {
      streams.push(handlers)
      return { unsubscribe: vi.fn() }
    }
  )
}))

vi.mock('../../../../store/index', () => ({
  useAppStore: { getState: () => ({ settings: null }), subscribe: () => () => {} }
}))

const binding = { kind: 'opencode', id: 'acc_1' } as const
const snapshot = {
  type: 'snapshot',
  snapshot: { opencode: { accounts: [{ id: 'acc_1', label: 'Work' }] } }
}

describe('OpenCode account labels', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    streams.length = 0
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reopens the accounts stream after a drop while a session still shows its account', async () => {
    const release = subscribeSessionAccount('session_1', binding, () => {})
    await vi.advanceTimersByTimeAsync(0)
    streams[0].onEvent(snapshot)
    expect(readSessionAccount('session_1')).toBe('Work')

    streams[0].onClose()
    expect(readSessionAccount('session_1')).toBeNull()
    await vi.advanceTimersByTimeAsync(30_000)

    expect(streams).toHaveLength(2)
    streams[1].onEvent(snapshot)
    expect(readSessionAccount('session_1')).toBe('Work')
    release()
    await vi.advanceTimersByTimeAsync(0)
  })

  it('does not reopen the stream once no session shows an account', async () => {
    const release = subscribeSessionAccount('session_1', binding, () => {})
    await vi.advanceTimersByTimeAsync(0)
    streams[0].onError(new Error('socket closed'))
    release()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(streams).toHaveLength(1)
  })

  it('keeps the backoff when another session subscribes during an outage', async () => {
    const releaseFirst = subscribeSessionAccount('session_1', binding, () => {})
    await vi.advanceTimersByTimeAsync(0)
    streams[0].onClose()
    const releaseSecond = subscribeSessionAccount('session_2', binding, () => {})
    await vi.advanceTimersByTimeAsync(0)

    expect(streams).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(streams).toHaveLength(2)
    releaseFirst()
    releaseSecond()
    await vi.advanceTimersByTimeAsync(0)
  })
})
