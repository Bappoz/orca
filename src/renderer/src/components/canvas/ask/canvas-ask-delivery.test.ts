import { expect, it } from 'vitest'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { askMayHaveArrived } from './canvas-ask-delivery'

const refusal = (code: string): RuntimeRpcCallError =>
  new RuntimeRpcCallError({
    id: '1',
    ok: false,
    error: { code, message: code },
    _meta: { runtimeId: 'r' }
  })

it('blocks a resend only when the reply was lost, not when the host refused', () => {
  expect(askMayHaveArrived(refusal('runtime_timeout'))).toBe(true)
  expect(askMayHaveArrived(new Error('socket hang up'))).toBe(true)
  expect(askMayHaveArrived(refusal('invalid_argument'))).toBe(false)
  expect(askMayHaveArrived(refusal('forbidden'))).toBe(false)
})
