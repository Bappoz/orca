import {
  RuntimeConnectionChangedBeforeSendError,
  RuntimeRpcCallError
} from '@/runtime/rpc/calls/runtime-rpc-result'

/** Codes a lost connection answers with, after which the host may still have sent the turn. */
const LOST_REPLY = /timeout|unavailable|closed|busy|epoch/

export function askMayHaveArrived(error: unknown): boolean {
  if (error instanceof RuntimeRpcCallError) {
    return LOST_REPLY.test(error.code)
  }
  return !(error instanceof RuntimeConnectionChangedBeforeSendError)
}
