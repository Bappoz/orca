import { create } from 'zustand'
import type { CanvasFocusRequest } from '../../../../../shared/canvas/canvas-ops'

// Ships in the main chunk (the app shell listens even while Canvas is closed): keep it free of the
// canvas store and React Flow, which stay in the lazy CanvasPage chunk.
type PendingCanvasFocus = {
  request: CanvasFocusRequest | null
  set: (request: CanvasFocusRequest) => void
  /** Clears the request if it is still the one with `seq`, and returns it. */
  take: (seq: number) => CanvasFocusRequest | null
}

export const usePendingCanvasFocus = create<PendingCanvasFocus>()((set, get) => ({
  request: null,
  set: (request) => set({ request }),
  take: (seq) => {
    const { request } = get()
    if (!request || request.seq !== seq) {
      return null
    }
    set({ request: null })
    return request
  }
}))
