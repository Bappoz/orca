import type { CanvasBoard } from '../../../../shared/canvas/canvas-model'
import {
  isReadableCanvasBoardEntry,
  mergeCanvasBoardForSave,
  normalizePersistedCanvasBoards,
  readableCanvasBoardIndex
} from '../../../../shared/canvas/canvas-normalize'
import type { StoreRuntimeState } from '../store-runtime-state'
import type { WriteSchedulingOperations } from '../profile-writing/write-scheduling'
import { scheduleSave } from '../profile-writing/write-scheduling'

type CanvasRuntime = Pick<StoreRuntimeState, 'state' | 'readCanvasAssetRecoveryInventory'>

/** The profile domains a canvas write changes. */
const CANVAS_SAVE_DOMAINS = ['canvasBoards'] as const

const canvasPersistenceContext = Symbol('CanvasPersistence')
type CanvasPersistenceContext = {
  runtime: CanvasRuntime
  scheduling: WriteSchedulingOperations
  // The boards read from the persisted entries, until those entries change.
  read: { entries: readonly unknown[]; boards: CanvasBoard[] } | null
}

/**
 * Boards persist as their raw entries, so what a newer build wrote (a newer board version, item
 * kinds or fields this build does not know) survives this build's writes. Reads see only the
 * boards and items this build understands.
 */
export class CanvasPersistence {
  readonly [canvasPersistenceContext]: CanvasPersistenceContext

  constructor(runtime: CanvasRuntime, scheduling: WriteSchedulingOperations) {
    this[canvasPersistenceContext] = { runtime, scheduling, read: null }
  }

  async getCanvasAssetInventory(signal?: AbortSignal): Promise<readonly unknown[] | undefined> {
    const { runtime } = this[canvasPersistenceContext]
    const initial = runtime.state.canvasBoards ?? []
    const recovery = await runtime.readCanvasAssetRecoveryInventory?.(signal)
    return recovery && [initial, runtime.state.canvasBoards ?? [], ...recovery]
  }

  getCanvasBoards(): readonly CanvasBoard[] {
    const context = this[canvasPersistenceContext]
    const entries = context.runtime.state.canvasBoards
    if (!entries) {
      return []
    }
    if (context.read?.entries !== entries) {
      context.read = { entries, boards: normalizePersistedCanvasBoards(entries).boards }
    }
    return context.read.boards
  }

  /** Replaces the board's entry in place, keeping what this build cannot read, or appends. */
  saveCanvasBoard(board: CanvasBoard): void {
    const { runtime, scheduling } = this[canvasPersistenceContext]
    const entries = runtime.state.canvasBoards ?? []
    const index = readableCanvasBoardIndex(entries, board.id)
    runtime.state.canvasBoards =
      index === -1
        ? [...entries, board]
        : entries.map((entry, i) => (i === index ? mergeCanvasBoardForSave(entry, board) : entry))
    scheduleSave(scheduling, CANVAS_SAVE_DOMAINS)
  }

  /**
   * Removes every entry this build reads as the board: reads show only the first of several
   * entries with one id, so removing just that one would bring the next back.
   */
  removeCanvasBoard(board: Pick<CanvasBoard, 'id'>): boolean {
    const { runtime, scheduling } = this[canvasPersistenceContext]
    const entries = runtime.state.canvasBoards ?? []
    const kept = entries.filter((entry) => !isReadableCanvasBoardEntry(entry, board.id))
    if (kept.length === entries.length) {
      return false
    }
    runtime.state.canvasBoards = kept
    scheduleSave(scheduling, CANVAS_SAVE_DOMAINS)
    return true
  }
}
