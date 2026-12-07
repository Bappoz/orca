import { create } from 'zustand'
import { translate } from '@/i18n/i18n'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import type { CanvasBoardFrame, CanvasBoardSummary } from '../../../../../shared/canvas/canvas-ops'
import * as client from './canvas-board-client'
import { forgetCanvasHistory } from '../undo/canvas-undo-history'
import { applyAndRecord } from '../undo/record-user-ops'
import { foldCanvasBoardFrame } from './canvas-board-frames'
import { errorCode, reportCanvasFailure } from './canvas-failure'
import { createSnapshotRefresh } from './canvas-snapshot-refresh'
import type { CanvasTool } from './canvas-tools'
import {
  readCanvasViewOptions,
  writeCanvasViewOptions,
  type CanvasViewOptions
} from './canvas-view-options'
import { whiteboardCreateOp, type CanvasShapeVariant } from '../whiteboard/place-whiteboard-item'

export type CanvasViewport = { x: number; y: number; zoom: number }
export type CanvasCreateRequest = {
  kind: 'agent' | 'terminal' | 'bot'
  point: { x: number; y: number }
}
export type CanvasPageStatus = 'loading' | 'ready' | 'unsupported' | 'error'

type CanvasState = {
  status: CanvasPageStatus
  boards: CanvasBoardSummary[]
  openBoardIds: string[]
  activeBoardId: string | null
  boardsById: Record<string, CanvasBoard>
  staleBoardIds: Record<string, number>
  /** Session-only in PR 3; view options persist per profile later. */
  viewportByBoardId: Record<string, CanvasViewport>
  activeTool: CanvasTool
  shapeVariant: CanvasShapeVariant
  pendingSelectId: string | null
  minimapOpen: boolean
  /** Per profile, read once from renderer storage. */
  viewOptions: CanvasViewOptions
  /** Flow-space point where the New agent / Terminal popover opens; null when closed. */
  createRequest: CanvasCreateRequest | null
}

type CanvasActions = {
  loadBoards: () => Promise<void>
  /** Re-reads the board list; a response older than the latest request is dropped. */
  refreshBoards: () => Promise<void>
  openBoard: (boardId: string, options?: { newTab?: boolean }) => void
  closeBoard: (boardId: string) => void
  createBoard: (name: string) => Promise<void>
  renameBoard: (boardId: string, name: string) => Promise<void>
  duplicateBoard: (boardId: string) => Promise<void>
  deleteBoard: (boardId: string) => Promise<void>
  applyFrame: (boardId: string, frame: CanvasBoardFrame) => void
  refreshBoardSnapshot: (
    boardId: string,
    minRev?: number,
    options?: { fresh?: boolean }
  ) => Promise<CanvasBoard>
  setViewport: (boardId: string, viewport: CanvasViewport) => void
  setActiveTool: (tool: CanvasTool) => void
  chooseShape: (shape: CanvasShapeVariant) => void
  placeWhiteboardItem: (boardId: string, point: CanvasCreateRequest['point']) => Promise<void>
  takePendingSelection: (id: string) => boolean
  toggleMinimap: () => void
  setViewOption: <K extends keyof CanvasViewOptions>(key: K, value: CanvasViewOptions[K]) => void
  requestCreate: (kind: CanvasCreateRequest['kind'], point: CanvasCreateRequest['point']) => void
  clearCreate: () => void
}

const storedViewOptions = readCanvasViewOptions()

const initialState: CanvasState = {
  status: 'loading',
  boards: [],
  openBoardIds: [],
  activeBoardId: null,
  boardsById: {},
  staleBoardIds: {},
  viewportByBoardId: {},
  activeTool: 'select',
  shapeVariant: 'rectangle',
  pendingSelectId: null,
  minimapOpen: storedViewOptions.minimapDefault,
  viewOptions: storedViewOptions,
  createRequest: null
}

export { reportCanvasFailure }

export const useCanvasStore = create<CanvasState & CanvasActions>()((set, get) => {
  let listRequest = 0
  const placingBoards = new Set<string>()
  const refreshList = async (): Promise<void> => {
    const request = ++listRequest
    try {
      const boards = await client.listBoards()
      if (request === listRequest) {
        set({ boards })
      }
    } catch {
      // The list is a convenience; the open board keeps streaming.
    }
  }
  const storeBoard = (board: CanvasBoard): void =>
    set((state) => {
      const current = state.boardsById[board.id]
      return current && current.rev >= board.rev
        ? state
        : { boardsById: { ...state.boardsById, [board.id]: board } }
    })
  /** Retries once when only other fields moved the rev; another writer's rename wins and is shown. */
  const renameAtLatestRev = async (seen: CanvasBoard, name: string): Promise<CanvasBoard> => {
    try {
      return await client.renameBoard(seen.id, name, seen.rev)
    } catch (error) {
      if (errorCode(error) !== 'stale_rev') {
        throw error
      }
      const fresh = await client.getBoard(seen.id)
      if (fresh.name !== seen.name) {
        storeBoard(fresh)
        throw error
      }
      return client.renameBoard(seen.id, name, fresh.rev)
    }
  }
  const forgetBoard = (boardId: string): void => {
    forgetCanvasHistory(boardId)
    get().closeBoard(boardId)
    set((state) => {
      const { [boardId]: _gone, ...boardsById } = state.boardsById
      const { [boardId]: _stale, ...staleBoardIds } = state.staleBoardIds
      return {
        boardsById,
        staleBoardIds,
        boards: state.boards.filter((board) => board.id !== boardId)
      }
    })
  }

  return {
    ...initialState,
    loadBoards: async () => {
      try {
        const boards = await client.listBoards()
        set({ boards, status: 'ready' })
        if (!get().activeBoardId && boards[0]) {
          get().openBoard(boards[0].id)
        }
      } catch (error) {
        set({ status: errorCode(error) === 'method_not_found' ? 'unsupported' : 'error' })
      }
    },
    refreshBoards: refreshList,
    openBoard: (boardId, options) =>
      set((state) => {
        if (state.openBoardIds.includes(boardId)) {
          return state.activeBoardId === boardId
            ? state
            : { activeBoardId: boardId, pendingSelectId: null }
        }
        const activeIndex = state.activeBoardId
          ? state.openBoardIds.indexOf(state.activeBoardId)
          : -1
        const openBoardIds =
          options?.newTab || activeIndex < 0
            ? [...state.openBoardIds, boardId]
            : state.openBoardIds.map((id, index) => (index === activeIndex ? boardId : id))
        return { openBoardIds, activeBoardId: boardId, pendingSelectId: null }
      }),
    closeBoard: (boardId) =>
      set((state) => {
        const index = state.openBoardIds.indexOf(boardId)
        if (index === -1) {
          return state
        }
        const openBoardIds = state.openBoardIds.filter((id) => id !== boardId)
        const activeBoardId =
          state.activeBoardId === boardId
            ? (openBoardIds[index] ?? openBoardIds[index - 1] ?? null)
            : state.activeBoardId
        return {
          openBoardIds,
          activeBoardId,
          pendingSelectId: activeBoardId === state.activeBoardId ? state.pendingSelectId : null
        }
      }),
    createBoard: async (name) => {
      try {
        const board = await client.createBoard(name)
        storeBoard(board)
        get().openBoard(board.id, { newTab: true })
        await refreshList()
      } catch (error) {
        reportCanvasFailure(
          error,
          translate('canvas.toast.createFailed', 'Could not create the board.')
        )
      }
    },
    renameBoard: async (boardId, name) => {
      try {
        // A tab that is not streaming may hold an old rev, or no snapshot yet: read it then.
        const seen = get().boardsById[boardId] ?? (await client.getBoard(boardId))
        storeBoard(await renameAtLatestRev(seen, name))
        await refreshList()
      } catch (error) {
        reportCanvasFailure(
          error,
          translate('canvas.toast.renameFailed', 'Could not rename the board.')
        )
      }
    },
    duplicateBoard: async (boardId) => {
      try {
        const copy = await client.duplicateBoard(boardId)
        storeBoard(copy)
        get().openBoard(copy.id, { newTab: true })
        await refreshList()
      } catch (error) {
        reportCanvasFailure(
          error,
          translate('canvas.toast.duplicateFailed', 'Could not duplicate the board.')
        )
      }
    },
    deleteBoard: async (boardId) => {
      try {
        await client.deleteBoard(boardId)
        forgetBoard(boardId)
      } catch (error) {
        reportCanvasFailure(
          error,
          translate('canvas.toast.deleteFailed', 'Could not delete the board.')
        )
      }
    },
    applyFrame: (boardId, frame) => {
      if (frame.type === 'deleted') {
        forgetBoard(boardId)
        return
      }
      const patch = foldCanvasBoardFrame(get(), boardId, frame)
      if (patch) {
        set(patch)
      }
    },
    refreshBoardSnapshot: createSnapshotRefresh({
      read: (id) => get().boardsById[id],
      required: (id) => get().staleBoardIds[id] ?? 0,
      adopt: (id, board) => get().applyFrame(id, { type: 'snapshot', board })
    }),
    setViewport: (boardId, viewport) =>
      set((state) => ({ viewportByBoardId: { ...state.viewportByBoardId, [boardId]: viewport } })),
    setActiveTool: (tool) => set({ activeTool: tool }),
    chooseShape: (shapeVariant) => set({ activeTool: 'shape', shapeVariant }),
    placeWhiteboardItem: async (boardId, point) => {
      const { activeTool, activeBoardId, boardsById, shapeVariant, viewOptions } = get()
      const board = boardsById[boardId]
      if (boardId !== activeBoardId || !board || placingBoards.has(boardId)) {
        return
      }
      const noteColor = viewOptions.defaultNoteColor
      const op = whiteboardCreateOp(activeTool, point, shapeVariant, board.items, noteColor)
      if (!op) {
        return
      }

      placingBoards.add(boardId)
      try {
        const result = await applyAndRecord(boardId, [op], {
          read: () => get().boardsById[boardId],
          isStale: () => get().staleBoardIds[boardId] !== undefined,
          refresh: (minRev) => get().refreshBoardSnapshot(boardId, minRev)
        })
        const created = result.upserted[0]
        if (!created) {
          throw new Error('Canvas placement returned no created item')
        }
        if (get().activeBoardId === boardId) {
          set((state) => ({
            pendingSelectId: created.id,
            activeTool:
              state.activeTool === activeTool && state.shapeVariant === shapeVariant
                ? 'select'
                : state.activeTool
          }))
        }
      } catch (error) {
        reportCanvasFailure(
          error,
          translate('canvas.toast.placeItemFailed', 'Could not place the item.')
        )
      } finally {
        placingBoards.delete(boardId)
      }
    },
    takePendingSelection: (id) => {
      if (get().pendingSelectId !== id) {
        return false
      }
      set({ pendingSelectId: null })
      return true
    },
    toggleMinimap: () => set((state) => ({ minimapOpen: !state.minimapOpen })),
    setViewOption: (key, value) => {
      const viewOptions = { ...get().viewOptions, [key]: value }
      writeCanvasViewOptions(viewOptions)
      set(key === 'minimapDefault' ? { viewOptions, minimapOpen: Boolean(value) } : { viewOptions })
    },
    requestCreate: (kind, point) => set({ createRequest: { kind, point } }),
    clearCreate: () => set({ createRequest: null })
  }
})
