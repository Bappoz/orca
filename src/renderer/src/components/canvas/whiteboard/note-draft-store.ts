import { create } from 'zustand'
import { useCanvasStore } from '../state/canvas-store'

export type NoteDraftField = 'markdown' | 'text' | 'label' | 'reply'

/** An open edit. Its presence means the item is being edited; it outlives the node component, so
 *  panning an editing node out of the rendered set never loses the text. */
export type NoteDraft = {
  field: NoteDraftField
  text: string
  /** Revision and text the edit started from; the next save is checked against them. */
  baseRev: number
  baseText: string
  conflict: boolean
  /** The saved version the user has seen while resolving a conflict; Overwrite sends its rev. */
  reviewed: { text: string; rev: number } | null
  saving: boolean
}

type NoteDraftState = {
  draftsByBoardId: Record<string, Record<string, NoteDraft>>
  /** Starting an edit that is already open keeps the text typed so far. */
  open: (boardId: string, itemId: string, draft: NoteDraft) => void
  patch: (boardId: string, itemId: string, patch: Partial<NoteDraft>) => void
  close: (boardId: string, itemId: string) => void
  dropBoard: (boardId: string) => void
}

export const useNoteDraftStore = create<NoteDraftState>()((set) => ({
  draftsByBoardId: {},
  open: (boardId, itemId, draft) =>
    set((state) =>
      state.draftsByBoardId[boardId]?.[itemId]
        ? state
        : {
            draftsByBoardId: {
              ...state.draftsByBoardId,
              [boardId]: { ...state.draftsByBoardId[boardId], [itemId]: draft }
            }
          }
    ),
  patch: (boardId, itemId, patch) =>
    set((state) => {
      const current = state.draftsByBoardId[boardId]?.[itemId]
      return current
        ? {
            draftsByBoardId: {
              ...state.draftsByBoardId,
              [boardId]: { ...state.draftsByBoardId[boardId], [itemId]: { ...current, ...patch } }
            }
          }
        : state
    }),
  close: (boardId, itemId) =>
    set((state) => {
      const { [itemId]: gone, ...rest } = state.draftsByBoardId[boardId] ?? {}
      return gone ? { draftsByBoardId: { ...state.draftsByBoardId, [boardId]: rest } } : state
    }),
  dropBoard: (boardId) =>
    set((state) => {
      const { [boardId]: gone, ...rest } = state.draftsByBoardId
      return gone ? { draftsByBoardId: rest } : state
    })
}))

// A board the canvas store forgets (deleted) cannot receive its drafts any more.
useCanvasStore.subscribe((state, previous) => {
  for (const boardId of Object.keys(previous.boardsById)) {
    if (!(boardId in state.boardsById)) {
      useNoteDraftStore.getState().dropBoard(boardId)
    }
  }
})

/** Starts editing a note or text node from its flow data; other nodes are ignored. */
export function openNodeDraft(boardId: string, node: { id: string; data: unknown }): void {
  const data = node.data
  if (typeof data !== 'object' || data === null || !('kind' in data) || !('rev' in data)) {
    return
  }
  if (typeof data.rev !== 'number' || ('locked' in data && data.locked === true)) {
    return
  }
  const text =
    data.kind === 'note' && 'markdown' in data
      ? data.markdown
      : data.kind === 'text' && 'text' in data
        ? data.text
        : data.kind === 'arrow' && 'label' in data
          ? data.label
          : undefined
  if (typeof text !== 'string') {
    return
  }
  useNoteDraftStore.getState().open(boardId, node.id, {
    field: data.kind === 'note' ? 'markdown' : data.kind === 'arrow' ? 'label' : 'text',
    text,
    baseRev: data.rev,
    baseText: text,
    conflict: false,
    reviewed: null,
    saving: false
  })
}
