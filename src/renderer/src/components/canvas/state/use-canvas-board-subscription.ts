import { useEffect, useRef, useState } from 'react'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import type { CanvasBoardFrame } from '../../../../../shared/canvas/canvas-ops'
import { useCanvasStore } from './canvas-store'
import { retryDelayMs } from './stream-backoff'

const LOCAL = { kind: 'local' } as const
// A stream that dropped right after its snapshot is still failing; only a long-lived one is healthy.
const STABLE_CONNECTION_MS = 30_000

function isBoardFrame(value: unknown): value is CanvasBoardFrame {
  return typeof value === 'object' && value !== null && 'type' in value
}

function isBoardGone(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'board_not_found'
  )
}

/** Streams the active board. Only a missing board closes its tab; an ended stream, a dropped socket
 *  or a transport error keeps the board on screen and subscribes again with backoff. */
export function useCanvasBoardSubscription(boardId: string | null): void {
  const [generation, setGeneration] = useState(0)
  const failures = useRef(0)

  useEffect(() => {
    failures.current = 0
  }, [boardId])

  useEffect(() => {
    if (!boardId) {
      return
    }
    let alive = true
    let unsubscribe: (() => void) | null = null
    let retry: ReturnType<typeof setTimeout> | null = null
    let connectedAt: number | null = null
    const close = (): void => {
      alive = false
      unsubscribe?.()
      unsubscribe = null
    }
    const gone = (): void => {
      if (alive) {
        close()
        useCanvasStore.getState().applyFrame(boardId, { type: 'deleted' })
      }
    }
    const resubscribe = (): void => {
      if (!alive) {
        return
      }
      close()
      if (connectedAt !== null && Date.now() - connectedAt >= STABLE_CONNECTION_MS) {
        failures.current = 0
      }
      const delay = retryDelayMs(failures.current)
      failures.current += 1
      retry = setTimeout(() => setGeneration((value) => value + 1), delay)
    }
    const fail = (error: unknown): void => (isBoardGone(error) ? gone() : resubscribe())

    const request = subscribeRuntimeRpc(
      LOCAL,
      'canvas.subscribe',
      { boardId },
      {
        onEvent: (result) => {
          if (!alive || !isBoardFrame(result)) {
            return
          }
          if (result.type === 'snapshot') {
            connectedAt = Date.now()
          }
          if (result.type === 'end') {
            resubscribe()
            return
          }
          const store = useCanvasStore.getState()
          store.applyFrame(boardId, result)
          // A skipped rev: the snapshot replaces the stale copy; a failed fetch retries on the next frame.
          if (useCanvasStore.getState().staleBoardIds[boardId] !== undefined) {
            store.refreshBoardSnapshot(boardId).catch(() => undefined)
          }
          if (result.type === 'deleted') {
            close()
          }
        },
        onError: fail,
        // Only a remote transport reports its own close; the board is still there.
        onClose: resubscribe
      }
    )
    void request.then((subscription) => {
      if (alive) {
        unsubscribe = subscription.unsubscribe
      } else {
        subscription.unsubscribe()
      }
    }, fail)
    return () => {
      close()
      if (retry) {
        clearTimeout(retry)
      }
    }
  }, [boardId, generation])
}
