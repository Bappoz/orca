// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'

type Handlers = {
  onEvent: (r: unknown) => void
  onError: (e: unknown) => void
  onClose: () => void
}
const subscriptions = vi.hoisted((): Handlers[] => [])
vi.mock('@/runtime/rpc/subscriptions/runtime-rpc-subscribe', () => ({
  subscribeRuntimeRpc: vi.fn(async (_t: unknown, _m: string, _p: unknown, handlers: Handlers) => {
    subscriptions.push(handlers)
    return { unsubscribe: vi.fn() }
  })
}))

const { useCanvasStore } = await import('./canvas-store')
const { useCanvasBoardSubscription } = await import('./use-canvas-board-subscription')
const { makeBoard } = await import('./canvas-board.test-fixture')

const applyFrame = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  subscriptions.length = 0
  applyFrame.mockClear()
  useCanvasStore.setState({ ...useCanvasStore.getInitialState(), applyFrame })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function mount(): Promise<void> {
  renderHook(() => useCanvasBoardSubscription('b1'))
  await vi.advanceTimersByTimeAsync(0)
}

describe('useCanvasBoardSubscription', () => {
  it('drops the board only when the host says it does not exist', async () => {
    await mount()
    subscriptions[0].onError({ code: 'board_not_found' })
    expect(applyFrame).toHaveBeenCalledWith('b1', { type: 'deleted' })
  })

  it('keeps the board and subscribes again after a transport error', async () => {
    await mount()
    subscriptions[0].onEvent({ type: 'snapshot', board: makeBoard() })
    subscriptions[0].onError({ code: 'runtime_unavailable' })
    expect(applyFrame).not.toHaveBeenCalledWith('b1', { type: 'deleted' })
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(subscriptions.length).toBeGreaterThan(1)
  })

  it('subscribes again when the stream ends or the socket closes', async () => {
    await mount()
    subscriptions[0].onEvent({ type: 'end' })
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(subscriptions.length).toBe(2)
    subscriptions[1].onClose()
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(subscriptions.length).toBe(3)
  })

  it('keeps backing off while streams drop right after their snapshot', async () => {
    await mount()
    for (const index of [0, 1]) {
      subscriptions[index].onEvent({ type: 'snapshot', board: makeBoard() })
      subscriptions[index].onClose()
      await act(() => vi.advanceTimersByTimeAsync(1_000))
    }
    expect(subscriptions.length).toBe(2)
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(subscriptions.length).toBe(3)
  })

  it('starts over at the base delay once a connection stayed up for 30 s', async () => {
    await mount()
    subscriptions[0].onClose()
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    subscriptions[1].onEvent({ type: 'snapshot', board: makeBoard() })
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    subscriptions[1].onClose()
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(subscriptions.length).toBe(3)
  })
})
