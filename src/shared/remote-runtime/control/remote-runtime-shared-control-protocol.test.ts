import { describe, expect, it } from 'vitest'
import { getCleanupRequest } from './remote-runtime-shared-control-protocol'
import type { SharedControlLogicalSubscription } from './remote-runtime-shared-control-types'

describe('getCleanupRequest', () => {
  it('ends a run graph stream on the server by its request id', () => {
    const subscription = {
      requestId: 'req_1',
      method: 'orchestration.runGraphSubscribe',
      params: { id: 'run_1' },
      remoteSubscriptionId: null
    } satisfies Partial<SharedControlLogicalSubscription>

    expect(getCleanupRequest({ ...emptySubscription(), ...subscription })).toEqual({
      method: 'orchestration.runGraphUnsubscribe',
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
