import React from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useTranslate } from '@/i18n/use-translate'
import { useCanvasStore } from './state/canvas-store'
import { useCanvasBoardSubscription } from './state/use-canvas-board-subscription'
import { CanvasBoardTabs } from './CanvasBoardTabs'
import { CanvasEmptyState } from './CanvasEmptyState'
import { CanvasSurface } from './surface/CanvasSurface'
import { usePendingCanvasFocus } from './focus/canvas-focus-request'

/** The Canvas view; loaded lazily so React Flow stays out of the main chunk. */
export default function CanvasPage(): React.JSX.Element {
  const t = useTranslate()
  const status = useCanvasStore((s) => s.status)
  const activeBoardId = useCanvasStore((s) => s.activeBoardId)
  const hasActiveBoard = useCanvasStore((s) =>
    s.activeBoardId ? s.activeBoardId in s.boardsById : false
  )
  const loadBoards = useCanvasStore((s) => s.loadBoards)
  const createBoard = useCanvasStore((s) => s.createBoard)
  const openBoard = useCanvasStore((s) => s.openBoard)
  const latestBoard = useCanvasStore(
    useShallow((s) => {
      if (s.openBoardIds.length > 0 || s.boards.length === 0) {
        return null
      }
      const latest = s.boards.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a))
      return { id: latest.id, name: latest.name }
    })
  )

  React.useEffect(() => {
    void loadBoards()
  }, [loadBoards])
  // `orca canvas focus` names a board this window may not have open yet.
  const focusBoardId = usePendingCanvasFocus((s) => s.request?.boardId ?? null)
  React.useEffect(() => {
    if (status === 'ready' && focusBoardId) {
      openBoard(focusBoardId)
    }
  }, [status, focusBoardId, openBoard])
  useCanvasBoardSubscription(status === 'ready' ? activeBoardId : null)

  const onCreate = React.useCallback(() => {
    void createBoard(t('canvas.board.untitled', 'Untitled board'))
  }, [createBoard, t])

  return (
    <div className="orca-canvas flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      {status === 'ready' ? <CanvasBoardTabs onCreate={onCreate} /> : null}
      {status === 'ready' && activeBoardId ? (
        <div className="relative flex min-h-0 flex-1" data-canvas-board={activeBoardId}>
          {hasActiveBoard ? (
            <CanvasSurface boardId={activeBoardId} />
          ) : (
            <CanvasEmptyState
              status="loading"
              onCreate={onCreate}
              onRetry={() => void loadBoards()}
            />
          )}
        </div>
      ) : (
        <CanvasEmptyState
          status={status}
          latestBoard={latestBoard}
          onCreate={onCreate}
          onRetry={() => void loadBoards()}
          onOpen={openBoard}
        />
      )}
    </div>
  )
}
