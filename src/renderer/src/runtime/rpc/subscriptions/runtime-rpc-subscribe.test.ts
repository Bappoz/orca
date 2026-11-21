// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { subscribeRuntimeRpc } from './runtime-rpc-subscribe'

describe('subscribeRuntimeRpc on the local target', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('hands the runtime its transport error and close handlers', async () => {
    const subscribe = vi.fn().mockResolvedValue({ unsubscribe: vi.fn() })
    vi.stubGlobal('window', { api: { runtime: { subscribe } } })
    const onError = vi.fn()
    const onClose = vi.fn()

    await subscribeRuntimeRpc(
      { kind: 'local' },
      'canvas.subscribe',
      { boardId: 'b1' },
      {
        onEvent: vi.fn(),
        onError,
        onClose
      }
    )

    expect(subscribe).toHaveBeenCalledWith(
      { method: 'canvas.subscribe', params: { boardId: 'b1' } },
      expect.any(Function),
      { onError, onClose }
    )
  })
})
