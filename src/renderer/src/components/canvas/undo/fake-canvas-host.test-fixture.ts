import {
  CanvasItemSchema,
  type CanvasBoard,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import {
  CanvasItemDraftSchema,
  type CanvasApplyReceipt,
  type CanvasBoardFrame,
  type CanvasOp
} from '../../../../../shared/canvas/canvas-ops'

type Listener = (frame: CanvasBoardFrame) => void

/** In-memory stand-in for the main-process board: per-item revs, expectedRev checks, fresh ids on create. */
export function createFakeCanvasHost(
  initial: CanvasBoard,
  onFrame: Listener,
  options: { lagging?: boolean } = {}
) {
  let board = initial
  let held: CanvasBoardFrame[] = []
  let dropNext = false
  let counter = 0
  const staleRev = () => Object.assign(new Error('stale'), { code: 'stale_rev' })
  const frameMissing = (items: readonly CanvasItem[], frameId: string | null | undefined) =>
    frameId ? items.find((item) => item.id === frameId)?.kind !== 'frame' : false
  const commit = (next: CanvasBoard, upserted: CanvasItem[], removed: string[]): void => {
    board = next
    const { items: _items, ...meta } = next
    const frame: CanvasBoardFrame = { type: 'changes', rev: next.rev, upserted, removed, meta }
    if (dropNext) {
      dropNext = false
    } else if (options.lagging) {
      held.push(frame)
    } else {
      onFrame(frame)
    }
  }
  /** Delivers the held frames in order, as a stream catching up would. */
  function deliver(): void {
    const frames = held
    held = []
    frames.forEach(onFrame)
  }
  /** The next frame never reaches the subscriber, as a lost stream message. */
  function dropNextFrame(): void {
    dropNext = true
  }
  function snapshot(): CanvasBoard {
    return board
  }
  function applyOps(boardId: string, ops: CanvasOp[]): Promise<CanvasApplyReceipt> {
    if (boardId !== board.id) {
      return Promise.reject(new Error('unknown board'))
    }
    let items = board.items
    let pins = board.pins
    const upserted = new Map<string, CanvasItem>()
    const removed: string[] = []
    const rev = board.rev + 1
    for (const op of ops) {
      if (op.op === 'create') {
        const draft = CanvasItemDraftSchema.parse(op.item)
        if (frameMissing(items, 'frameId' in draft ? draft.frameId : null)) {
          return Promise.reject(new Error('Frame is not on this board'))
        }
        const top = Math.max(0, ...items.map((item) => item.z)) + 1
        const created = CanvasItemSchema.parse({
          frameId: null,
          ...draft,
          id: `fake-${++counter}`,
          z: top,
          author: { kind: 'user' },
          createdAt: 1,
          updatedAt: 1,
          rev: 1
        })
        items = [...items, created]
        upserted.set(created.id, created)
      } else if (op.op === 'update') {
        const current = items.find((item) => item.id === op.id)
        if (!current || current.rev !== op.expectedRev) {
          return Promise.reject(staleRev())
        }
        if (frameMissing(items, op.patch.frameId)) {
          return Promise.reject(new Error('Frame is not on this board'))
        }
        const next = CanvasItemSchema.parse({ ...current, ...op.patch, rev: current.rev + 1 })
        items = items.map((item) => (item.id === op.id ? next : item))
        upserted.set(next.id, next)
      } else if (op.op === 'delete') {
        const current = items.find((item) => item.id === op.id)
        if (!current || current.rev !== op.expectedRev) {
          return Promise.reject(staleRev())
        }
        items = items.filter((item) => item.id !== op.id)
        upserted.delete(op.id)
        removed.push(op.id)
      } else if (op.op === 'pin') {
        const { [op.nodeId]: _previous, ...rest } = pins
        pins = op.position ? { ...rest, [op.nodeId]: op.position } : rest
      }
    }
    commit({ ...board, rev, items, pins }, [...upserted.values()], removed)
    return Promise.resolve({ rev, upserted: [...upserted.values()], removed })
  }
  /** An agent's write: bumps the item's rev without touching the undo stack. */
  function agentPatch(id: string, patch: Record<string, unknown>): void {
    const current = board.items.find((item) => item.id === id)
    if (!current) {
      throw new Error('missing item')
    }
    const next = CanvasItemSchema.parse({ ...current, ...patch, rev: current.rev + 1 })
    commit(
      {
        ...board,
        rev: board.rev + 1,
        items: board.items.map((item) => (item.id === id ? next : item))
      },
      [next],
      []
    )
  }
  return { applyOps, agentPatch, deliver, dropNextFrame, snapshot, current: () => board }
}
