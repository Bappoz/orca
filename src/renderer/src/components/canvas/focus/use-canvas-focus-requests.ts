import { useEffect } from 'react'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { useAppStore } from '@/store'
import type { CanvasFocusFrame } from '../../../../../shared/canvas/canvas-ops'
import { shouldShowCanvasButton } from '../../sidebar/chrome/canvas-nav-visibility'
import { retryDelayMs } from '../state/stream-backoff'
import { usePendingCanvasFocus } from './canvas-focus-request'

const LOCAL = { kind: 'local' } as const

function isFocusFrame(value: unknown): value is CanvasFocusFrame {
  return typeof value === 'object' && value !== null && 'type' in value
}

/** One `canvas.focusSubscribe` stream with backoff; returns its close. */
function openFocusStream(): () => void {
  let alive = true
  let failures = 0
  let unsubscribe: (() => void) | null = null
  let retry: ReturnType<typeof setTimeout> | null = null
  // A late handle or callback from a replaced attempt is cancelled or ignored (see openRunStream).
  let attempt = 0
  const reconnect = (): void => {
    if (!alive || retry) {
      return
    }
    attempt += 1
    unsubscribe?.()
    unsubscribe = null
    retry = setTimeout(() => {
      retry = null
      connect()
    }, retryDelayMs(failures))
    failures += 1
  }
  const connect = (): void => {
    const mine = ++attempt
    const current = (): boolean => alive && mine === attempt
    void subscribeRuntimeRpc(
      LOCAL,
      'canvas.focusSubscribe',
      {},
      {
        onEvent: (result) => {
          if (!current() || !isFocusFrame(result)) {
            return
          }
          if (result.type === 'end') {
            reconnect()
            return
          }
          failures = 0
          usePendingCanvasFocus.getState().set(result.request)
          useAppStore.getState().openCanvasPage()
        },
        // An older host without canvas.focusSubscribe answers method_not_found; stop asking it.
        onError: (error) =>
          !current() ||
          (typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === 'method_not_found')
            ? undefined
            : reconnect(),
        onClose: () => current() && reconnect()
      }
    ).then(
      (subscription) => {
        if (current()) {
          unsubscribe = subscription.unsubscribe
        } else {
          subscription.unsubscribe()
        }
      },
      () => current() && reconnect()
    )
  }
  connect()
  return () => {
    alive = false
    attempt += 1
    unsubscribe?.()
    if (retry) {
      clearTimeout(retry)
    }
  }
}

/** Listens for `orca canvas focus` while Canvas is turned on: opens the view and leaves the request
 *  for the canvas page, which opens the board and fits the node. */
export function useCanvasFocusRequests(): void {
  const enabled = useAppStore((s) => shouldShowCanvasButton(s.settings))

  useEffect(() => (enabled ? openFocusStream() : undefined), [enabled])
}
