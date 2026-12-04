import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import type { CanvasApplyReceipt, CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { applyCanvasOpsTrackingCreates, forgetCanvasCreates } from '../state/canvas-created-items'

/** The board was closed or deleted before this queued action reached the host. */
export class BoardClosedError extends Error {
  constructor() {
    super('Board closed')
  }
}

type Entry = { write: boolean }

/** What a running action can ask of its queue. */
export type ActionContext = {
  /** False once the board was forgotten after this action was enqueued. */
  isOpen: () => boolean
  /** Called right before the host call: from then on the action is no longer "unsent". */
  markDispatched: () => void
}
type Queue = { tail: Promise<void>; active: number; generation: number; unsent: Set<Entry> }

const queues = new Map<string, Queue>()
const lastReceipts = new Map<string, CanvasApplyReceipt>()

function queueFor(boardId: string): Queue {
  const existing = queues.get(boardId)
  if (existing) {
    return existing
  }
  const created: Queue = { tail: Promise.resolve(), active: 0, generation: 0, unsent: new Set() }
  queues.set(boardId, created)
  return created
}

/** One queue per board, in order of issue: user writes and undo/redo commit and record in that order.
 *  An action still unsent when the board is forgotten is rejected without reaching the host. */
export function enqueueBoardWrite<T>(
  boardId: string,
  write: boolean,
  task: (context: ActionContext) => Promise<T>
): Promise<T> {
  const queue = queueFor(boardId)
  const generation = queue.generation
  const entry: Entry = { write }
  queue.unsent.add(entry)
  const start = async (): Promise<T> => {
    if (queue.generation !== generation) {
      queue.unsent.delete(entry)
      throw new BoardClosedError()
    }
    try {
      return await task({
        isOpen: () => queue.generation === generation,
        markDispatched: () => queue.unsent.delete(entry)
      })
    } finally {
      queue.unsent.delete(entry)
    }
  }
  // An idle queue starts at once, so a lone write reaches the host in the same turn.
  const run = queue.active === 0 ? start() : queue.tail.then(start)
  queue.active += 1
  queue.tail = run.then(
    () => undefined,
    () => undefined
  )
  void queue.tail.then(() => {
    queue.active -= 1
  })
  return run
}

/** Where the queue reads the stored board and gets an authoritative copy when it is behind. */
export type BoardSource = {
  read: () => CanvasBoard | undefined
  isStale: () => boolean
  /** A snapshot of at least `minRev`; never older than the board's own required rev. */
  refresh: (minRev: number) => Promise<CanvasBoard>
}

/** Sends one batch and remembers its receipt so the next action can tell the stored board is behind.
 *  If the board was forgotten while the host call ran, nothing is remembered: the caller gets
 *  BoardClosedError and one toast says the change may have been applied anyway. */
export async function sendBoardOps(
  boardId: string,
  ops: CanvasOp[],
  context: ActionContext,
  trackCreates = true,
  expectedRuntimeId?: string
): Promise<CanvasApplyReceipt> {
  context.markDispatched()
  const receipt = await (expectedRuntimeId
    ? applyCanvasOpsTrackingCreates(boardId, ops, trackCreates, expectedRuntimeId)
    : applyCanvasOpsTrackingCreates(boardId, ops, trackCreates))
  if (!context.isOpen()) {
    toast.error(
      translate(
        'canvas.sync.appliedAfterClose',
        'A change may have been applied after the board was closed.'
      )
    )
    throw new BoardClosedError()
  }
  lastReceipts.set(boardId, receipt)
  return receipt
}

/** The stored board when it already shows every own write and no gap; otherwise a fetched snapshot.
 *  Never waits for the stream. Returns a plain value when nothing is behind, so callers can stay
 *  synchronous; a fetch finishing after the board was closed throws BoardClosedError. */
export function currentBoard(
  boardId: string,
  source: BoardSource,
  context: ActionContext
): CanvasBoard | undefined | Promise<CanvasBoard> {
  const stored = source.read()
  const receipt = lastReceipts.get(boardId)
  const behind = receipt !== undefined && (stored?.rev ?? 0) < receipt.rev
  if (!behind && !(stored !== undefined && source.isStale())) {
    return stored
  }
  return source.refresh(receipt?.rev ?? 0).then((fetched) => {
    if (!context.isOpen()) {
      throw new BoardClosedError()
    }
    return fetched
  })
}

export function forgetBoardWrites(boardId: string): void {
  forgetCanvasCreates(boardId)
  lastReceipts.delete(boardId)
  const queue = queues.get(boardId)
  if (!queue) {
    return
  }
  queue.generation += 1
  if ([...queue.unsent].some((entry) => entry.write)) {
    toast.error(
      translate('canvas.sync.changesNotSaved', 'Changes not saved: the board was closed.')
    )
  }
  queue.unsent.clear()
}
