import { useEffect, useRef } from 'react'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import type { CanvasRunBinding } from '../../../../../shared/canvas/canvas-model'
import type { RunGraphFrame } from '../../../../../shared/orchestration/orchestration-run-graph'
import { retryDelayMs } from '../state/stream-backoff'
import { runKey } from './live-ids'
import { useLiveRunsStore } from './live-runs-store'
import { PULSE_MS } from './message-pulses'

function errorCode(error: unknown): string | null {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : null
}

function isRunGraphFrame(value: unknown): value is RunGraphFrame {
  return typeof value === 'object' && value !== null && 'type' in value
}

/** One Run's stream: `method_not_found` → unsupported and `run_not_found` → missing (both final);
 *  any other error, an ended stream or a closed socket → reconnecting with backoff, graph kept. */
function openRunStream(binding: CanvasRunBinding, key: string): () => void {
  const store = useLiveRunsStore.getState
  let alive = true
  let failures = 0
  let unsubscribe: (() => void) | null = null
  let retry: ReturnType<typeof setTimeout> | null = null
  let expiry: ReturnType<typeof setTimeout> | null = null
  // Each subscribe attempt owns a number; ending it bumps the number, so a late handle or callback
  // from an older attempt is cancelled or ignored instead of replacing the live one.
  let attempt = 0

  const stopStream = (): void => {
    attempt += 1
    unsubscribe?.()
    unsubscribe = null
  }
  const reconnect = (): void => {
    if (!alive || retry) {
      return
    }
    stopStream()
    store().markRun(key, 'reconnecting')
    retry = setTimeout(() => {
      retry = null
      connect()
    }, retryDelayMs(failures))
    failures += 1
  }
  const fail = (error: unknown): void => {
    if (!alive) {
      return
    }
    const code = errorCode(error)
    if (code === 'method_not_found' || code === 'run_not_found') {
      stopStream()
      store().markRun(key, code === 'method_not_found' ? 'unsupported' : 'missing')
      return
    }
    reconnect()
  }
  const connect = (): void => {
    const mine = ++attempt
    const current = (): boolean => alive && mine === attempt
    const request = subscribeRuntimeRpc(
      binding.target,
      'orchestration.runGraphSubscribe',
      { id: binding.runId },
      {
        onEvent: (result) => {
          if (!current() || !isRunGraphFrame(result)) {
            return
          }
          if (result.type === 'end') {
            reconnect()
            return
          }
          failures = 0
          store().applyRunFrame(key, result, Date.now())
          if (store().runs[key]?.pulses.length) {
            if (expiry) {
              clearTimeout(expiry)
            }
            expiry = setTimeout(() => store().expirePulses(key, Date.now()), PULSE_MS)
          }
        },
        onError: (error) => current() && fail(error),
        onClose: () => current() && reconnect()
      }
    )
    void request.then(
      (subscription) => {
        if (current()) {
          unsubscribe = subscription.unsubscribe
        } else {
          subscription.unsubscribe()
        }
      },
      (error: unknown) => current() && fail(error)
    )
  }

  store().markRun(key, 'loading')
  connect()
  return () => {
    alive = false
    stopStream()
    for (const timer of [retry, expiry]) {
      if (timer) {
        clearTimeout(timer)
      }
    }
    store().dropRun(key)
  }
}

/** Streams every bound Run of the board; a binding that stays keeps its stream across re-renders. */
export function useRunGraphSubscriptions(bindings: readonly CanvasRunBinding[]): void {
  const streams = useRef(new Map<string, () => void>())

  useEffect(() => {
    const wanted = new Map<string, CanvasRunBinding>()
    for (const binding of bindings) {
      if (binding.state === 'bound') {
        wanted.set(runKey(binding.target, binding.runId), binding)
      }
    }
    for (const [key, close] of streams.current) {
      if (!wanted.has(key)) {
        close()
        streams.current.delete(key)
      }
    }
    for (const [key, binding] of wanted) {
      if (!streams.current.has(key)) {
        streams.current.set(key, openRunStream(binding, key))
      }
    }
  }, [bindings])

  useEffect(() => {
    const open = streams.current
    return () => {
      for (const close of open.values()) {
        close()
      }
      open.clear()
    }
  }, [])
}
