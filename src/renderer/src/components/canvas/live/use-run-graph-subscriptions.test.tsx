// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { CanvasRunBinding } from '../../../../../shared/canvas/canvas-model'

type Handlers = {
  onEvent: (r: unknown) => void
  onError: (e: unknown) => void
  onClose: () => void
}
type Call = {
  target: unknown
  method: string
  params: unknown
  handlers: Handlers
  unsubscribe: ReturnType<typeof vi.fn>
}
const calls = vi.hoisted((): Call[] => [])
// When set, each subscribe resolves only when the test releases it, in any order.
const held = vi.hoisted((): { on: boolean; releases: (() => void)[] } => ({
  on: false,
  releases: []
}))
vi.mock('@/runtime/rpc/subscriptions/runtime-rpc-subscribe', () => ({
  subscribeRuntimeRpc: vi.fn(
    async (target: unknown, method: string, params: unknown, handlers: Handlers) => {
      const unsubscribe = vi.fn()
      calls.push({ target, method, params, handlers, unsubscribe })
      if (held.on) {
        await new Promise<void>((resolve) => held.releases.push(resolve))
      }
      return { unsubscribe }
    }
  )
}))

const { useLiveRunsStore } = await import('./live-runs-store')
const { useRunGraphSubscriptions } = await import('./use-run-graph-subscriptions')
const { graph } = await import('./run-graph.test-fixture')

const ENV = { kind: 'environment', environmentId: 'e1' } as const
function binding(overrides: Partial<CanvasRunBinding> = {}): CanvasRunBinding {
  return { target: ENV, runId: 'r1', state: 'bound', source: 'manual', ...overrides }
}
const K = 'run:env:e1:r1'
const runs = () => useLiveRunsStore.getState().runs

beforeEach(() => {
  vi.useFakeTimers()
  calls.length = 0
  held.on = false
  held.releases.length = 0
  useLiveRunsStore.setState(useLiveRunsStore.getInitialState(), true)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function mount(bindings: CanvasRunBinding[]) {
  const hook = renderHook(({ list }) => useRunGraphSubscriptions(list), {
    initialProps: { list: bindings }
  })
  await act(() => vi.advanceTimersByTimeAsync(0))
  return hook
}

describe('useRunGraphSubscriptions', () => {
  it('subscribes with the binding target and marks the Run loading', async () => {
    await mount([binding()])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      target: ENV,
      method: 'orchestration.runGraphSubscribe',
      params: { id: 'r1' }
    })
    expect(runs()[K].status).toBe('loading')
    act(() => calls[0].handlers.onEvent({ type: 'snapshot', graph: graph() }))
    expect(runs()[K].status).toBe('live')
  })

  it('shows unsupported when the host lacks runGraphSubscribe and does not retry', async () => {
    await mount([binding()])
    act(() => calls[0].handlers.onError({ code: 'method_not_found' }))
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(runs()[K].status).toBe('unsupported')
    expect(calls).toHaveLength(1)
  })

  it('marks missing on run_not_found without retrying', async () => {
    await mount([binding()])
    act(() => calls[0].handlers.onError({ code: 'run_not_found' }))
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(runs()[K].status).toBe('missing')
    expect(calls).toHaveLength(1)
  })

  it('keeps the graph and resubscribes after a transport error, a stream end or a socket close', async () => {
    await mount([binding()])
    const g = graph()
    act(() => calls[0].handlers.onEvent({ type: 'snapshot', graph: g }))
    act(() => calls[0].handlers.onError({ code: 'runtime_unavailable' }))
    expect(runs()[K]).toMatchObject({ status: 'reconnecting', graph: g })
    await act(() => vi.advanceTimersByTimeAsync(999))
    expect(calls).toHaveLength(1)
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(calls).toHaveLength(2)
    expect(calls[1]).toMatchObject({ target: ENV, params: { id: 'r1' } })
    act(() => calls[1].handlers.onEvent({ type: 'end' }))
    await act(() => vi.advanceTimersByTimeAsync(2_000))
    expect(calls).toHaveLength(3)
    act(() => calls[2].handlers.onClose())
    await act(() => vi.advanceTimersByTimeAsync(4_000))
    expect(calls).toHaveLength(4)
  })

  it('unsubscribes and forgets a Run when its binding is detached', async () => {
    const hook = await mount([binding()])
    act(() => calls[0].handlers.onEvent({ type: 'snapshot', graph: graph() }))
    hook.rerender({ list: [binding({ state: 'detached' })] })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(calls[0].unsubscribe).toHaveBeenCalled()
    expect(runs()[K]).toBeUndefined()
  })

  it('keeps an existing stream when another binding is added', async () => {
    const hook = await mount([binding()])
    hook.rerender({ list: [binding(), binding({ runId: 'r2' })] })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(calls).toHaveLength(2)
    expect(calls[0].unsubscribe).not.toHaveBeenCalled()
  })

  it('cancels a subscription that resolves after its retry already replaced it', async () => {
    held.on = true
    const hook = await mount([binding()])
    act(() => calls[0].handlers.onClose())
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(calls).toHaveLength(2)
    await act(async () => held.releases[1]())
    await act(async () => held.releases[0]())
    expect(calls[0].unsubscribe).toHaveBeenCalled()
    hook.unmount()
    expect(calls[1].unsubscribe).toHaveBeenCalled()
  })
})
