import { describe, expect, it } from 'vitest'
import { getCleanupRequest } from './remote-runtime-shared-control-protocol'
import type { SharedControlLogicalSubscription } from './remote-runtime-shared-control-types'

describe('getCleanupRequest', () => {
  it.each([
    ['orchestration.runGraphSubscribe', 'orchestration.runGraphUnsubscribe'],
    ['canvas.subscribe', 'canvas.unsubscribe'],
    ['canvas.focusSubscribe', 'canvas.unsubscribe']
  ])('ends a %s stream on the server by its request id', (method, cleanup) => {
    const subscription = {
      requestId: 'req_1',
      method,
      params: {},
      remoteSubscriptionId: null
    } satisfies Partial<SharedControlLogicalSubscription>

    expect(getCleanupRequest({ ...emptySubscription(), ...subscription })).toEqual({
      method: cleanup,
      params: { subscriptionId: 'req_1' }
    })
  })
})

function emptySubscription(): SharedControlLogicalSubscription {
  return {
    requestId: '',
    method: '',
    params: null,
    retainedParamsBytes: 0,
    callbacks: { onResponse: () => {}, onError: () => {}, onClose: () => {} },
    sent: false,
    closed: false,
    closeAfterReady: false,
    remoteSubscriptionId: null
  }
}
