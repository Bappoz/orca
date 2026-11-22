import { create } from 'zustand'

type CanvasLivePane = {
  /** The one agent card whose real terminal is portaled into the board; null shows previews only. */
  live: { boardId: string; nodeId: string } | null
  open: (boardId: string, nodeId: string) => void
  close: () => void
}

export const useCanvasLivePane = create<CanvasLivePane>()((set) => ({
  live: null,
  open: (boardId, nodeId) => set({ live: { boardId, nodeId } }),
  close: () => set({ live: null })
}))
