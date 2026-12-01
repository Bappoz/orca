import type { CanvasApplyReceipt } from '../../../../../shared/canvas/canvas-ops'
import { useCanvasStore } from '../state/canvas-store'

const CATCH_UP_LIMIT_MS = 5000
// Module state, because an arrow's handles unmount while it is culled or deselected.
const holders = new Map<string, AbortController>()

/** Resolves once the store holds `rev`, whether the stream or the read gets there, or on release. */
function boardReached(boardId: string, rev: number, released: AbortSignal): Promise<void> {
  const reached = (): boolean => (useCanvasStore.getState().boardsById[boardId]?.rev ?? rev) >= rev
  if (released.aborted || reached()) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const done = (): void => {
      released.removeEventListener('abort', done)
      unsubscribe()
      resolve()
    }
    released.addEventListener('abort', done)
    const unsubscribe = useCanvasStore.subscribe(() => {
      if (reached()) {
        done()
      }
    })
    // A failed catch-up is not a failed save; the stream or the limit still opens the fence.
    void useCanvasStore
      .getState()
      .refreshBoardSnapshot(boardId, rev)
      .catch(() => {})
  })
}

/** Runs one save per arrow at a time, because the next one reads its expected rev from the store.
 *  A save asked for meanwhile is dropped. */
export async function saveArrowBehindFence(
  boardId: string,
  itemId: string,
  save: () => Promise<CanvasApplyReceipt>
): Promise<void> {
  const key = `${boardId}:${itemId}`
  if (holders.has(key)) {
    return
  }
  const holder = new AbortController()
  holders.set(key, holder)
  const release = (): void => {
    clearTimeout(limit)
    holder.abort()
    // After the limit the key may belong to a later save.
    if (holders.get(key) === holder) {
      holders.delete(key)
    }
  }
  // Armed before the save: its receipt may never settle.
  const limit = setTimeout(release, CATCH_UP_LIMIT_MS)
  try {
    const { rev } = await save()
    await boardReached(boardId, rev, holder.signal)
  } finally {
    release()
  }
}
