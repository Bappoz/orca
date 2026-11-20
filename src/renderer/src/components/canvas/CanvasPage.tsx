import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useCanvasStore } from './state/canvas-store'
import { useCanvasBoardSubscription } from './state/use-canvas-board-subscription'
import { CanvasBoardTabs } from './CanvasBoardTabs'
import { CanvasEmptyState } from './CanvasEmptyState'
import { CanvasSurface } from './surface/CanvasSurface'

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

  React.useEffect(() => {
    void loadBoards()
  }, [loadBoards])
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
        <CanvasEmptyState status={status} onCreate={onCreate} onRetry={() => void loadBoards()} />
      )}
    </div>
  )
}
