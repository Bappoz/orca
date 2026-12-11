import type { RpcContext } from '../../core'

let sequence = 0
/**
 * Run a stream until its client leaves; `start` returns the stream's stop.
 * `start` may call `endStream` once its source is gone, so a client that never unsubscribes does not keep it open.
 */
export async function streamUntilClosed(
  kind: string,
  { runtime, signal, connectionId, requestId }: RpcContext,
  emitEnd: () => void,
  start: (endStream: () => void) => () => void,
  prepare?: () => Promise<unknown>
): Promise<void> {
  if (signal?.aborted) {
    return
  }
  // Register before awaits so an unsubscribe arriving during setup cancels before `start()` runs.
  const key = `${kind}:${connectionId ?? 'local'}:${++sequence}`
  let released = false
  let stop: (() => void) | null = null
  let finish: (() => void) | null = null
  let endOnRelease = true
  const release = () => runtime.cleanupSubscription(key)
  // The source already sent its own last frame, so no `end` follows.
  const endStream = () => {
    endOnRelease = false
    release()
  }
  runtime.registerSubscriptionCleanup(
    key,
    () => {
      if (released) {
        return
      }
      released = true
      stop?.()
      stop = null
      signal?.removeEventListener('abort', release)
      if (endOnRelease) {
        emitEnd()
      }
      finish?.()
    },
    connectionId,
    // Lets a client on a shared socket end this one stream by its request id.
    requestId
  )
  signal?.addEventListener('abort', release, { once: true })
  if (signal?.aborted) {
    release()
    return
  }
  try {
    if (prepare) {
      await prepare()
    }
  } catch (error) {
    if (released) {
      return
    }
    endOnRelease = false
    release()
    throw error
  }
  if (released || signal?.aborted) {
    release()
    return
  }
  await new Promise<void>((resolve) => {
    finish = resolve
    try {
      stop = start(endStream)
    } catch (error) {
      endOnRelease = false
      release()
      throw error
    }
    if (released || signal?.aborted) {
      release()
    }
  })
}
