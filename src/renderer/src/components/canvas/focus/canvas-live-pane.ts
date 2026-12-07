import { create } from 'zustand'

type BrowserFocusRequest = {
  boardId: string
  nodeId: string
  controller: AbortController
}

type CanvasLivePane = {
  live: { boardId: string; nodeId: string } | null
  pendingBrowser: BrowserFocusRequest | null
  open: (boardId: string, nodeId: string) => void
  close: (boardId?: string) => void
  startBrowser: (boardId: string, nodeId: string) => BrowserFocusRequest | null
  finishBrowser: (request: BrowserFocusRequest) => void
  cancelBrowser: (boardId: string) => void
}

export const useCanvasLivePane = create<CanvasLivePane>()((set, get) => ({
  live: null,
  pendingBrowser: null,
  open: (boardId, nodeId) => {
    const previous = get().pendingBrowser
    set({ live: { boardId, nodeId }, pendingBrowser: null })
    previous?.controller.abort()
  },
  close: (boardId) => {
    const { live, pendingBrowser } = get()
    const focused = live ?? pendingBrowser
    if (focused && (boardId === undefined || focused.boardId === boardId)) {
      set({ live: null, pendingBrowser: null })
      pendingBrowser?.controller.abort()
    }
  },
  startBrowser: (boardId, nodeId) => {
    const previous = get().pendingBrowser
    if (previous?.boardId === boardId && previous.nodeId === nodeId) {
      return null
    }
    const request = { boardId, nodeId, controller: new AbortController() }
    set({ live: null, pendingBrowser: request })
    previous?.controller.abort()
    return request
  },
  finishBrowser: (request) => {
    if (get().pendingBrowser === request) {
      set({ pendingBrowser: null })
    }
  },
  cancelBrowser: (boardId) => {
    const { pendingBrowser, close } = get()
    if (pendingBrowser?.boardId === boardId) {
      close(boardId)
    }
  }
}))
