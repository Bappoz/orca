import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebRuntimeSubscriptionCallbacks } from '../../runtime/client/web-runtime-subscription-contract'

const subscribeMock = vi.hoisted(() => vi.fn())

vi.mock('../../runtime/client/web-runtime-calls', () => ({
  callRuntimeEnvelope: vi.fn(),
  getRemoteRuntimeStatus: vi.fn()
}))
vi.mock('../../runtime/client/web-runtime-session', () => ({
  getClientForEnvironment: () => ({ subscribe: subscribeMock }),
  manuallyDisconnectedEnvironmentIds: new Set<string>(),
  requireActiveEnvironment: () => ({ id: 'env-1' })
}))

const { createWebRuntimeApi } = await import('./web-runtime-api')

describe('web runtime subscribe', () => {
  beforeEach(() => {
    subscribeMock.mockReset()
    subscribeMock.mockResolvedValue({ unsubscribe: vi.fn() })
  })

  it('delivers transport errors and socket close to the caller', async () => {
    const onError = vi.fn()
    const onClose = vi.fn()
    await createWebRuntimeApi().subscribe!({ method: 'canvas.subscribe' }, vi.fn(), {
      onError,
      onClose
    })
    const callbacks: WebRuntimeSubscriptionCallbacks = subscribeMock.mock.calls[0][2]

    callbacks.onError?.({ code: 'runtime_unavailable', message: 'down' })
    callbacks.onClose?.()

    expect(onError).toHaveBeenCalledWith({ code: 'runtime_unavailable', message: 'down' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
