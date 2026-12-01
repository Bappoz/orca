import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import {
  beforeDeadline,
  DEADLINE_PASSED,
  monotonicNow
} from '../../../../../shared/concurrency/deadline-settle-notifier'
import { RemoteRuntimeClientError } from '../../../../../shared/remote-runtime/remote-runtime-client-error'
import { getBoard } from './canvas-board-client'

type SnapshotStore = {
  read: (boardId: string) => CanvasBoard | undefined
  /** The rev the stored board must reach before it is no longer behind (a gap's rev), or 0. */
  required: (boardId: string) => number
  adopt: (boardId: string, board: CanvasBoard) => void
}

const MAX_FETCHES = 4
const SNAPSHOT_DEADLINE_MS = 10_000

/** Reads a board from the host, returning one at or above `minRev` and the board's own watermark.
 *  Callers for one board share a read, but a read that began before a caller's rev was known is
 *  discarded for it and repeated, so no caller gets a snapshot older than what it needs. */
export function createSnapshotRefresh(
  store: SnapshotStore
): (boardId: string, minRev?: number, options?: { fresh?: boolean }) => Promise<CanvasBoard> {
  const requests = new Map<string, Promise<CanvasBoard>>()
  const needed = new Map<string, number>()

  async function load(boardId: string, minRev = 0, fresh = false): Promise<CanvasBoard> {
    const deadline = monotonicNow() + SNAPSHOT_DEADLINE_MS
    for (let fetches = 0; fetches < MAX_FETCHES; fetches++) {
      const board = await beforeDeadline(getBoard(boardId), deadline)
      if (board === DEADLINE_PASSED) {
        throw new RemoteRuntimeClientError('runtime_timeout', 'Timed out reading the Canvas board.')
      }
      if (board.rev < Math.max(minRev, needed.get(boardId) ?? 0, store.required(boardId))) {
        continue
      }
      const current = store.read(boardId)
      if (fresh && current && current.rev > board.rev) {
        continue
      }
      if (current && board.rev > current.rev) {
        store.adopt(boardId, board)
      }
      // Stream updates can reorder items, while reconciliation pairs creates in host order.
      return !fresh && current && current.rev >= board.rev ? current : board
    }
    throw new Error('The board snapshot is behind the host.')
  }

  function refresh(
    boardId: string,
    minRev = 0,
    options?: { fresh?: boolean }
  ): Promise<CanvasBoard> {
    // A lost write response needs a read that started after the failed request.
    if (options?.fresh) {
      return load(boardId, minRev, true)
    }
    needed.set(boardId, Math.max(needed.get(boardId) ?? 0, minRev))
    const pending = requests.get(boardId)
    const request =
      pending ??
      load(boardId).finally(() => {
        requests.delete(boardId)
        needed.delete(boardId)
      })
    requests.set(boardId, request)
    return request.then((board) => (board.rev >= minRev ? board : refresh(boardId, minRev)))
  }
  return refresh
}
