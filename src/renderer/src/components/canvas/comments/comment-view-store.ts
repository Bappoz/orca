import { create } from 'zustand'
import { useCanvasStore } from '../state/canvas-store'

export type CommentComposerDraft = {
  point: { x: number; y: number }
  attachedTo?: string
  text: string
  saving: boolean
}

type CommentView = {
  showResolved: boolean
  toggleResolved: () => void
  composers: Record<string, CommentComposerDraft>
  openByBoardId: Record<string, string | null>
  pending: Record<string, boolean>
  setComposer: (boardId: string, draft: CommentComposerDraft | null) => void
  patchComposer: (boardId: string, patch: Partial<CommentComposerDraft>) => void
  openThread: (boardId: string, itemId: string | null) => void
  setPending: (key: string, pending: boolean) => void
}

export const useCommentViewStore = create<CommentView>()((set) => ({
  showResolved: false,
  toggleResolved: () => set((state) => ({ showResolved: !state.showResolved })),
  composers: {},
  openByBoardId: {},
  pending: {},
  setComposer: (boardId, draft) =>
    set((state) => {
      const { [boardId]: _previous, ...rest } = state.composers
      return { composers: draft ? { ...rest, [boardId]: draft } : rest }
    }),
  patchComposer: (boardId, patch) =>
    set((state) => {
      const draft = state.composers[boardId]
      return draft
        ? { composers: { ...state.composers, [boardId]: { ...draft, ...patch } } }
        : state
    }),
  openThread: (boardId, itemId) =>
    set((state) => ({ openByBoardId: { ...state.openByBoardId, [boardId]: itemId } })),
  setPending: (key, pending) => set((state) => ({ pending: { ...state.pending, [key]: pending } }))
}))

useCanvasStore.subscribe((state, previous) => {
  for (const [boardId, itemId] of Object.entries(useCommentViewStore.getState().openByBoardId)) {
    if (!itemId) {
      continue
    }
    const before = previous.boardsById[boardId]?.items.find((item) => item.id === itemId)
    const after = state.boardsById[boardId]?.items.find((item) => item.id === itemId)
    if (
      before &&
      (!after ||
        (after.kind === 'comment' &&
          after.resolved &&
          before.kind === 'comment' &&
          !before.resolved))
    ) {
      useCommentViewStore.getState().openThread(boardId, null)
    }
  }
})
