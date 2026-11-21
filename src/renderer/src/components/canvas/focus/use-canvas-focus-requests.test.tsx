// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'

type Handlers = {
  onEvent: (r: unknown) => void
  onError: (e: unknown) => void
  onClose: () => void
}
type Call = { handlers: Handlers; unsubscribe: ReturnType<typeof vi.fn> }
const calls = vi.hoisted((): Call[] => [])
const releases = vi.hoisted((): (() => void)[] => [])
vi.mock('@/runtime/rpc/subscriptions/runtime-rpc-subscribe', () => ({
  subscribeRuntimeRpc: vi.fn(async (_t: unknown, _m: string, _p: unknown, handlers: Handlers) => {
    const unsubscribe = vi.fn()
    calls.push({ handlers, unsubscribe })
    // Resolves only when the test releases it, in any order.
    await new Promise<void>((resolve) => releases.push(resolve))
    return { unsubscribe }
  })
}))
vi.mock('@/store', () => {
  const state = { settings: { showCanvasButton: true }, openCanvasPage: vi.fn() }
  const useAppStore = Object.assign(<T,>(select: (s: typeof state) => T) => select(state), {
    getState: () => state
  })
  return { useAppStore }
})

const { useCanvasFocusRequests } = await import('./use-canvas-focus-requests')

beforeEach(() => {
  vi.useFakeTimers()
  calls.length = 0
  releases.length = 0
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useCanvasFocusRequests', () => {
  it('cancels a subscription that resolves after its retry already replaced it', async () => {
    const hook = renderHook(() => useCanvasFocusRequests())
    await act(() => vi.advanceTimersByTimeAsync(0))
    act(() => calls[0].handlers.onClose())
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(calls).toHaveLength(2)
    await act(async () => releases[1]())
    await act(async () => releases[0]())
    expect(calls[0].unsubscribe).toHaveBeenCalled()
    hook.unmount()
    expect(calls[1].unsubscribe).toHaveBeenCalled()
  })
})
