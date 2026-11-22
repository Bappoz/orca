import { useEffect } from 'react'
import { useCanvasLivePane } from './canvas-live-pane'

/** Ends this board's live pane when the board changes or the surface unmounts. */
export function useCloseLivePaneOnLeave(boardId: string): void {
  useEffect(
    () => () => {
      const { live, close } = useCanvasLivePane.getState()
      if (live?.boardId === boardId) {
        close()
      }
    },
    [boardId]
  )
}
